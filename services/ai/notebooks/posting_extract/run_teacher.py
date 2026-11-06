"""교사 모델 일괄 실행 (백그라운드용). 배치마다 저장하고, 다시 실행하면 끝난 공고는 건너뛴다.

python run_teacher.py --manifest DIR/manifest_pilot.jsonl --out DIR/labels_v3_32b_pilot.jsonl --model PATH [--batch 32]
GPU는 Device0만 보이는 환경(커널 runtime-env의 CUDA_VISIBLE_DEVICES)에서 실행한다.
"""
import argparse
import hashlib
import importlib
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
# v4 생산자와 SQL 수입기가 공유하는 CPU 검증 모듈. 독립 GPU 묶음에는 collector도 포함한다.
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))


def checked_record(record, ext, item):
    """실패 원출력은 보존하고 성공 label만 반환한다."""
    result = {k: v for k, v in record.items() if k not in (
        "label", "stats", "known_ratio", "status", "error", "evidence_repairs", "composition_version",
        "model_raw", "model_raw_sha256", "raw_kind", "classification_repairs",
    )}
    result.update(model_raw=result["raw"], model_raw_sha256=hashlib.sha256(result["raw"].encode("utf-8")).hexdigest(),
                  raw_kind="model_response")
    try:
        if result["finish_reason"] != "stop":
            raise ValueError(f"incomplete_generation:{result['finish_reason']}")
        align = getattr(ext, "align_output", None)
        if callable(align):
            result["raw"], repairs = align(result["model_raw"], item)
            if repairs:
                result.update(raw_kind="evidence_aligned", composition_version="exact-source-evidence-v1",
                              evidence_repairs=repairs)
        deduplicate = getattr(ext, "deduplicate_output", None)
        if callable(deduplicate):
            result["raw"], repairs = deduplicate(result["raw"], item)
            if repairs:
                result.update(raw_kind="source_grounded", composition_version="exact-source-repair-v1",
                              classification_repairs=repairs)
        result["label"], result["stats"] = ext.postprocess(result["raw"], item)
        result["known_ratio"] = round(ext.known_ratio(result["label"]), 3)
        result["status"], result["error"] = "ok", None
    except Exception as exc:  # noqa: BLE001 -- 실패도 원문과 함께 남긴다
        result["label"], result["status"], result["error"] = None, "failed", f"{type(exc).__name__}: {str(exc)[:500]}"
    return result


def validated_attempts(record, item, ext, llm, params, tile_root, retries):
    """최초 실패와 제한된 재추출을 모두 기록한다. 검사를 완화하거나 값을 보충하지 않는다."""
    if not 0 <= retries <= 2:
        raise ValueError("validation_retries는 0~2")
    current = checked_record(record, ext, item)
    if retries:
        current["attempt"] = 0
    yield current
    for attempt in range(1, retries + 1):
        if current["status"] == "ok" or current["finish_reason"] != "stop":
            break
        messages = ext.build_repair_messages(item, tile_root, current["raw"], current["error"])
        started = time.time()
        output = llm.chat([messages], params, use_tqdm=False)[0]
        if len(output.outputs) != 1:
            raise ValueError("검증 재시도는 단일 출력만 허용한다")
        generated = output.outputs[0]
        candidate = {
            **current, "raw": generated.text, "finish_reason": generated.finish_reason,
            "prompt_tokens": len(output.prompt_token_ids or []), "output_tokens": len(generated.token_ids),
            "sec_per_item": round(time.time() - started, 2), "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
            "attempt": attempt, "retry_of_raw_sha256": hashlib.sha256(current["raw"].encode("utf-8")).hexdigest(),
        }
        current = checked_record(candidate, ext, item)
        yield current


def validated_batch_attempts(pairs, ext, llm, params, tile_root, retries, retry_batch_size):
    """공고별 피드백을 섞지 않고 같은 재시도 차수의 실패만 묶는다."""
    if not 0 <= retries <= 2 or retry_batch_size < 1:
        raise ValueError("validation_retries는 0~2, retry_batch_size는 1 이상")
    pairs = list(pairs)
    current = []
    for record, item in pairs:
        checked = checked_record(record, ext, item)
        if retries:
            checked["attempt"] = 0
        current.append(checked)
        # 최초 성공·실패를 모두 저장한 뒤 재추출한다. 한 공고의 지연이 다른 원출력 저장을 막지 않는다.
        yield checked
    for attempt in range(1, retries + 1):
        pending = [i for i, record in enumerate(current)
                   if record["status"] != "ok" and record["finish_reason"] == "stop"]
        for start in range(0, len(pending), retry_batch_size):
            indices = pending[start:start + retry_batch_size]
            messages = [ext.build_repair_messages(pairs[i][1], tile_root, current[i]["raw"], current[i]["error"])
                        for i in indices]
            started = time.time()
            outputs = llm.chat(messages, params, use_tqdm=False)
            elapsed = time.time() - started
            if len(outputs) != len(indices) or any(len(output.outputs) != 1 for output in outputs):
                raise ValueError("검증 재시도는 공고마다 단일 출력을 순서대로 반환해야 한다")
            for index, output in zip(indices, outputs, strict=True):
                previous = current[index]
                generated = output.outputs[0]
                candidate = {
                    **previous, "raw": generated.text, "finish_reason": generated.finish_reason,
                    "prompt_tokens": len(output.prompt_token_ids or []), "output_tokens": len(generated.token_ids),
                    "sec_per_item": round(elapsed / len(indices), 2), "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                    "attempt": attempt, "retry_batch_size": len(indices),
                    "retry_of_raw_sha256": hashlib.sha256(previous["raw"].encode("utf-8")).hexdigest(),
                }
                current[index] = checked_record(candidate, ext, pairs[index][1])
                yield current[index]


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
    ap.add_argument("--max-images", type=int, default=16, help="프롬프트 하나에 넣는 이미지(타일) 최대 수 (EXP-0160)")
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
    ap.add_argument("--validation-retries", type=int, choices=(0, 1, 2),
                    help="검증 실패 피드백 재추출 상한. 생략 시 생산자 설정 (v4.2=2, 기존 v3=0)")
    ap.add_argument("--retry-batch-size", type=int, default=1,
                    help="같은 초기 배치의 실패를 재추출할 묶음 크기. 기본 1은 기존 순차 처리")
    a = ap.parse_args()
    if a.batch < 1 or a.retry_batch_size < 1:
        ap.error("batch와 retry-batch-size는 1 이상이어야 한다")
    ext = importlib.import_module(a.extract_module)
    MODEL_SCHEMA, PROMPT_VERSION, build_messages = ext.MODEL_SCHEMA, ext.PROMPT_VERSION, ext.build_messages
    retries = a.validation_retries if a.validation_retries is not None else getattr(ext, "VALIDATION_RETRIES", 0)
    if retries and (a.n != 1 or not hasattr(ext, "build_repair_messages")):
        ap.error("검증 재추출은 n=1 및 피드백을 지원하는 생산자만 허용한다")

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
              limit_mm_per_prompt={"image": a.max_images}, allowed_local_media_path=str(tile_root.resolve()), seed=a.seed,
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
            if len(outs) != len(batch) or any(len(out.outputs) != a.n for out in outs):
                raise ValueError("초기 생성은 입력 공고 수와 n 설정에 맞는 출력을 반환해야 한다")
            sec = (time.time() - t0) / len(batch)
            retry_pairs = []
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
                if retries and a.retry_batch_size > 1:
                    retry_pairs.append((rec, it))
                    continue
                for checked in validated_attempts(rec, it, ext, llm, params, tile_root, retries):
                    f.write(json.dumps(checked, ensure_ascii=False) + "\n")
                    f.flush()
                    os.fsync(f.fileno())
            if retry_pairs:
                for checked in validated_batch_attempts(
                    retry_pairs, ext, llm, params, tile_root, retries, a.retry_batch_size,
                ):
                    f.write(json.dumps(checked, ensure_ascii=False) + "\n")
                    f.flush()
                    os.fsync(f.fileno())
            f.flush()
            os.fsync(f.fileno())
            print(f"[teacher] {s + len(batch)}/{len(todo)} {sec:.1f}s/건", flush=True)
    print("[teacher] DONE", flush=True)


if __name__ == "__main__":
    main()
