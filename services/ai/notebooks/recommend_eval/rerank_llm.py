"""EXP-0036: 추천 후보를 LLM이 다시 판정해 순위를 매긴다 (GPU 서버, vLLM).

python rerank_llm.py --candidates candidates.jsonl --model Qwen/Qwen3-VL-8B-Instruct --out scores_8b.jsonl
- 입력 한 줄: {"persona": {...}, "posting": {...}, "key", "rank"} (make_candidates로 만든 후보)
- 출력 한 줄: {"key", "score"(0~10), "reason", "evidence"} + 공고별 생성 시간
- 사용자 자료와 공고 요약만 보고 판단한다. 근거(evidence)는 공고 요약에 있는 문장을 그대로 옮기게 한다.
"""
import argparse
import json
import os
import time
from pathlib import Path

PROMPT = """당신은 채용 추천의 관련도 판정자다. 구직자 정보와 공고 하나를 읽고, 이 공고를 이 구직자에게 추천할 만한지 0~10점으로 매긴다.

기준
- 구직자의 경험·기술이 공고의 직무와 자격요건·우대사항에 실제로 맞는지 내용으로 판단한다. 단어가 겹치는 것만으로 높게 주지 않는다.
- 구직자가 정한 조건(희망 직무 분야·고용 형태·근무 지역·기업 형태)을 공고가 분명히 어기면 2점 이하로 준다. 공고에 정보가 없는 것은 위반이 아니다.
- 신입 구직자에게 여러 해 경력을 요구하는 공고는 낮게 준다.
- 9~10: 바로 지원할 만큼 잘 맞음, 6~8: 관련 있고 지원해 볼 만함, 3~5: 분야는 비슷하나 맞는 점이 약함, 0~2: 맞지 않음
- reason은 한국어 한 문장(60자 이내)으로, 구직자의 어떤 경험·기술이 공고의 어떤 요건과 맞거나 안 맞는지 쓴다.
- evidence는 공고 정보에 있는 문장 하나를 글자 그대로 옮긴다. 맞는 문장이 없으면 빈 문자열이다.
JSON 객체 하나만 출력한다."""

SCHEMA = {"type": "object", "additionalProperties": False, "required": ["score", "reason", "evidence"],
          "properties": {"score": {"type": "integer", "minimum": 0, "maximum": 10},
                         "reason": {"type": "string", "maxLength": 200},
                         "evidence": {"type": "string", "maxLength": 300}}}


def user_text(row):
    ps, po = row["persona"], row["posting"]
    profile = ps["profile"]
    lines = ["[구직자]", f"요약: {ps['summary']}",
             "조건: " + json.dumps(ps["conditions"], ensure_ascii=False),
             "기술: " + ", ".join(profile.get("skills") or []),
             "경험: " + " / ".join(profile.get("experiences") or []),
             "", "[공고]", f"회사: {po['company']} ({po.get('companyType') or '-'})", f"제목: {po['title']}"]
    for p in po["positions"]:
        lines.append(f"- 직무: {p['name']} | 분류: {p['category']} | 고용 형태: {', '.join(p.get('employmentTypes') or []) or '정보 없음'}"
                     f" | 근무지: {p['location']}")
        if p.get("requirements"):
            lines.append("  자격요건: " + " / ".join(p["requirements"]))
        if p.get("preferred"):
            lines.append("  우대사항: " + " / ".join(p["preferred"]))
    return "\n".join(lines)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--gpu-mem", type=float, default=0.45)
    ap.add_argument("--max-model-len", type=int, default=8192)
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").split("\n") if line.strip()]
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from vllm import LLM, SamplingParams
    from vllm.sampling_params import StructuredOutputsParams
    llm = LLM(model=a.model, max_model_len=a.max_model_len, gpu_memory_utilization=a.gpu_mem, seed=0,
              limit_mm_per_prompt={"image": 0})
    params = SamplingParams(temperature=0, max_tokens=300, structured_outputs=StructuredOutputsParams(json=SCHEMA))
    messages = [[{"role": "system", "content": PROMPT}, {"role": "user", "content": user_text(r)}] for r in rows]
    # 페르소나 하나(후보 30개)를 한 요청 묶음으로 보낼 때의 시간을 따로 잰다 (실시간 응답 추정)
    by_persona = {}
    for i, r in enumerate(rows):
        by_persona.setdefault(r["persona"]["id"], []).append(i)
    outs, timings = [None] * len(rows), {}
    for pid, idx in by_persona.items():
        t0 = time.time()
        res = llm.chat([messages[i] for i in idx], params, use_tqdm=False)
        timings[pid] = round(time.time() - t0, 2)
        for i, o in zip(idx, res):
            outs[i] = o.outputs[0].text
    with a.out.open("w", encoding="utf-8") as f:
        for r, text in zip(rows, outs):
            try:
                got = json.loads(text)
            except json.JSONDecodeError:
                got = {"score": None, "reason": "", "evidence": "", "error": "json"}
            f.write(json.dumps({"key": r["key"], **got}, ensure_ascii=False) + "\n")
    (a.out.with_suffix(".timing.json")).write_text(json.dumps({"model": a.model, "seconds_per_persona": timings},
                                                              ensure_ascii=False, indent=1), encoding="utf-8")
    print("[rerank] DONE", json.dumps(timings), flush=True)


if __name__ == "__main__":
    main()
