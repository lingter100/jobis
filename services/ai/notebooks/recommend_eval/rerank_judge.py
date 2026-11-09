"""EXP-0170: 판정자 Qwen3-VL-32B가 검색 문장과 후보 공고 요약의 관련 등급(0~3)을 매긴다 (GPU 서버, Device0).

  CUDA_VISIBLE_DEVICES=<Device0> python rerank_judge.py --candidates candidates.jsonl --out judge_32b.jsonl
- 재순위(8B, 0~10점)와 다른 지침이다. 판정자에게는 원래 문장만 보여 주고, 해석한 조건·기술과 순위·출처는 알리지 않는다.
- 질의마다 후보 전체(최대 30개)를 판정한다. 어떤 순서든 상위 10개의 등급이 모두 있어 nDCG@10을 정확히 잴 수 있다.
- 출력 한 줄: {"qid", "id", "grade"(0~3 또는 null), "reason"}
"""
import argparse
import json
import os
import time
from pathlib import Path

JUDGE = """너는 채용 공고 검색 품질 평가자다. 구직자가 쓴 검색 문장과 공고 요약 하나를 읽고, 이 공고가 문장에 담긴 의도에 얼마나 맞는지 0~3 등급을 매긴다.

등급
3: 바로 지원할 만함 — 원하는 일과 조건이 맞고, 문장에 적힌 경험·기술이 요건에 맞는다
2: 관련 있음 — 원하는 일과 같은 분야이고 일부가 맞는다
1: 약함 — 분야가 비슷하지만 핵심이 다르다
0: 무관하거나, 문장에 적힌 조건(지역·고용 형태·기업 형태·경력 등)을 분명히 어긴다

- 공고에 정보가 없는 조건은 어긴 것으로 보지 않는다.
- 문장에 없는 조건을 지어내지 않는다.
- reason에 판단 근거를 한 문장(80자 이내)으로 먼저 쓰고 grade를 매긴다. JSON 객체 하나만 출력한다."""
SCHEMA = {"type": "object", "additionalProperties": False, "required": ["reason", "grade"],
          "properties": {"reason": {"type": "string", "maxLength": 160},
                         "grade": {"type": "integer", "minimum": 0, "maximum": 3}}}


def messages(text, posting):
    return [{"role": "system", "content": JUDGE}, {"role": "user", "content": f"[구직자 문장]\n{text}\n\n{posting}"}]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model", default="Qwen/Qwen3-VL-32B-Instruct")
    ap.add_argument("--gpu-mem", type=float, default=0.55)
    ap.add_argument("--max-model-len", type=int, default=6144)
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    pairs = [(row["qid"], row["text"], it) for row in rows for it in row["items"]]
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from vllm import LLM, SamplingParams
    from vllm.sampling_params import StructuredOutputsParams

    llm = LLM(model=a.model, max_model_len=a.max_model_len, gpu_memory_utilization=a.gpu_mem, seed=0,
              limit_mm_per_prompt={"image": 0})
    params = SamplingParams(temperature=0, max_tokens=200,
                            structured_outputs=StructuredOutputsParams(json=SCHEMA, disable_any_whitespace=True))
    started = time.time()
    outs = llm.chat([messages(text, it["posting"]) for _, text, it in pairs], params, use_tqdm=False)
    with a.out.open("w", encoding="utf-8") as f:
        for (qid, _, it), out in zip(pairs, outs):
            try:
                got = json.loads(out.outputs[0].text)
            except (ValueError, IndexError):
                got = {}
            grade = got.get("grade") if isinstance(got.get("grade"), int) else None
            f.write(json.dumps({"qid": qid, "id": it["id"], "grade": grade, "reason": got.get("reason", "")},
                               ensure_ascii=False) + "\n")
    print("[judge] DONE", json.dumps({"pairs": len(pairs), "sec": round(time.time() - started, 1)}), flush=True)


if __name__ == "__main__":
    main()
