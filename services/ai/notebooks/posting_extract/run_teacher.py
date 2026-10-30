"""교사 모델 일괄 실행 (백그라운드용). 배치마다 저장하고, 다시 실행하면 끝난 공고는 건너뛴다.

python run_teacher.py --manifest DIR/manifest_pilot.jsonl --out DIR/labels_v3_32b_pilot.jsonl --model PATH [--batch 32]
GPU는 Device0만 보이는 환경(커널 runtime-env의 CUDA_VISIBLE_DEVICES)에서 실행한다.
"""
import argparse
import importlib
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model", required=True, help="로컬 모델 경로 또는 허깅페이스 ID (캐시에 있어야 함)")
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--limit", type=int)
    ap.add_argument("--exclude", type=Path, help="학습에서 뺄 공고 id 목록 jsonl ({\"id\": ...})")
    ap.add_argument("--max-model-len", type=int, default=49152)
    ap.add_argument("--max-tokens", type=int, default=6144)
    ap.add_argument("--gpu-mem", type=float, default=0.85)
    # 결정적 생성(0)은 반복에 한 번 빠지면 못 빠져나온다. 실패 건 재시도에서만 무작위성·반복 억제를 준다 (TS-0005)
    ap.add_argument("--temperature", type=float, default=0.0)
    ap.add_argument("--repetition-penalty", type=float, default=1.0)
    ap.add_argument("--no-ban-whitespace", dest="ban_whitespace", action="store_false",
                    help="탭·줄바꿈 토큰 금지를 끈다 (비교 실험용)")
    ap.add_argument("--extract-module", default="extract_v3",
                    help="입력·프롬프트·후처리 모듈 (extract_v3 또는 extract_v32, EXP-0009)")
    ap.add_argument("--quantization", help="vLLM 양자화 방식 (예: fp8). 지정하지 않으면 원래 정밀도 (EXP-0007)")
    ap.add_argument("--n", type=int, default=1, help="공고마다 뽑을 출력 수 (self-consistency, EXP-0012). 출력마다 한 줄")
    ap.add_argument("--seed", type=int, default=0, help="vLLM 난수 시드")
    a = ap.parse_args()
    ext = importlib.import_module(a.extract_module)
    MODEL_SCHEMA, PROMPT_VERSION, build_messages = ext.MODEL_SCHEMA, ext.PROMPT_VERSION, ext.build_messages
    known_ratio, postprocess = ext.known_ratio, ext.postprocess

    # splitlines()는 본문 속 U+2028 같은 문자에서도 줄을 나눠 JSON이 깨지므로 개행 문자로만 나눈다
    items = [json.loads(line) for line in a.manifest.read_text(encoding="utf-8").split("\n") if line.strip()]
    if a.exclude:
        banned = {json.loads(line)["id"] for line in a.exclude.read_text(encoding="utf-8").split("\n") if line.strip()}
        items = [it for it in items if it["id"] not in banned]
    done = set()
    if a.out.exists():
        for line in a.out.read_text(encoding="utf-8").split("\n"):
            try:
                r = json.loads(line)
            except json.JSONDecodeError:
                continue  # 중간에 끊긴 마지막 줄은 다시 처리
            # 실패한 공고는 다시 처리한다 (같은 id의 마지막 성공 기록을 쓰면 된다)
            if r.get("prompt_version") == PROMPT_VERSION and r.get("model") == a.model and r.get("status") == "ok":
                done.add(r["id"])
    todo = [it for it in items if it["id"] not in done][: a.limit]
    print(f"[teacher] 전체 {len(items)}, 완료 {len(done)}, 이번 {len(todo)}", flush=True)
    if not todo:
        return

    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    import torch
    from vllm import LLM, SamplingParams
    from vllm.sampling_params import StructuredOutputsParams

    assert torch.cuda.device_count() == 1, "Device0 하나만 보여야 한다 (CUDA_VISIBLE_DEVICES 확인)"
    tile_root = a.manifest.parent
    llm = LLM(model=a.model, max_model_len=a.max_model_len, gpu_memory_utilization=a.gpu_mem,
              limit_mm_per_prompt={"image": 16}, allowed_local_media_path=str(tile_root.resolve()), seed=a.seed,
              quantization=a.quantization)
    sampling = {"temperature": a.temperature, "max_tokens": a.max_tokens, "repetition_penalty": a.repetition_penalty}
    if a.temperature > 0:
        sampling["top_p"] = 0.9
    # 모델이 JSON 구조 사이에 탭·줄바꿈을 반복하며 출력 한도를 다 쓰는 실패가 있다 (TS-0005).
    # disable_any_whitespace는 이 환경에서 적용되지 않았으므로, 탭·줄바꿈이 든 토큰 자체를 금지한다.
    # 압축 JSON에는 탭·줄바꿈이 필요 없고, 문자열 안 줄바꿈은 이스케이프(\n 두 글자)로 쓸 수 있다.
    structured = StructuredOutputsParams(json=MODEL_SCHEMA, disable_any_whitespace=True)
    logit_bias = None
    if a.ban_whitespace:
        tok = llm.get_tokenizer()
        special = set(tok.all_special_ids)
        # vLLM은 logit_bias를 1,024개까지만 받는다. 반복에 쓰인 공백 전용 토큰(탭·줄바꿈 포함)만 금지한다.
        banned = []
        for i in range(len(tok)):
            s = tok.decode([i])
            if i not in special and s and s.isspace() and any(c in s for c in "\t\n\r"):
                banned.append(i)
        banned = banned[:1024]
        logit_bias = {i: -100.0 for i in banned}
        sampling["banned_whitespace_tokens"] = len(banned)
        print(f"[teacher] 탭·줄바꿈 토큰 {len(banned)}개 금지", flush=True)
    if a.n > 1:
        sampling["n"] = a.n
    params = SamplingParams(**{k: v for k, v in sampling.items() if k != "banned_whitespace_tokens"},
                            structured_outputs=structured, logit_bias=logit_bias)

    a.out.parent.mkdir(parents=True, exist_ok=True)
    with a.out.open("a", encoding="utf-8") as f:
        for s in range(0, len(todo), a.batch):
            batch = todo[s:s + a.batch]
            t0 = time.time()
            outs = llm.chat([build_messages(it, tile_root) for it in batch], params, use_tqdm=False)
            sec = (time.time() - t0) / len(batch)
            for it, output, o, k in ((it, out, o, k) for it, out in zip(batch, outs) for k, o in enumerate(out.outputs)):
                rec = {"id": it["id"], "split": it.get("split"), "model": a.model, "prompt_version": PROMPT_VERSION,
                       "sampling": sampling, "finish_reason": o.finish_reason, "raw": o.text,
                       "prompt_tokens": len(output.prompt_token_ids or []), "output_tokens": len(o.token_ids),
                       "sec_per_item": round(sec, 2), "created_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
                if a.quantization:
                    rec["quantization"] = a.quantization
                if getattr(ext, "POSTPROCESS_VERSION", None):
                    rec["postprocess_version"] = ext.POSTPROCESS_VERSION
                if a.n > 1:
                    rec["sample"] = k
                try:
                    if o.finish_reason != "stop":
                        raise ValueError(f"incomplete_generation:{o.finish_reason}")
                    rec["label"], rec["stats"] = postprocess(o.text, it)
                    rec["known_ratio"] = round(known_ratio(rec["label"]), 3)
                    rec["status"], rec["error"] = "ok", None
                except Exception as e:  # noqa: BLE001 -- 실패도 원문과 함께 남긴다
                    rec["label"], rec["status"], rec["error"] = None, "failed", f"{type(e).__name__}: {str(e)[:500]}"
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
            print(f"[teacher] {s + len(batch)}/{len(todo)} {sec:.1f}s/건", flush=True)
    print("[teacher] DONE", flush=True)


if __name__ == "__main__":
    main()
