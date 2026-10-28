"""EXP-0037: 리랭커 증류 학습용 가상 구직자를 만든다 (GPU 서버, vLLM). 실제 사용자 자료는 쓰지 않는다.

python gen_personas.py --model Qwen/Qwen3-VL-32B-Instruct --out personas_train.json
- 씨앗: 직무 분야 12 × 신입/경력 × PER명. 지역·기업 형태 조건은 시드로 무작위로 붙인다(조건은 코드가 정하고 LLM은 바꾸지 않는다).
- LLM은 씨앗에 맞는 요약·기술·관심 키워드·경험 문장만 만든다. 평가 페르소나(personas.json)와 같은 문장이 나오면 뺀다.
"""
import argparse
import json
import os
import random
from pathlib import Path

CATEGORIES = ["경영·사무", "마케팅·광고·홍보", "무역·유통", "IT·인터넷", "생산·제조", "영업·고객상담", "건설", "금융",
              "연구개발·설계", "디자인", "미디어", "전문·특수직"]
REGIONS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남",
           "경북", "경남", "제주", "재택"]
COMPANY_TYPES = ["대기업", "공기업", "중견기업", "기타기업"]

PROMPT = """한국 취업 준비생·이직 희망자 한 명의 가상 프로필을 만든다. 실제 인물이 아닌 가상의 사람이다.
주어진 직무 분야·경력 구분·변형 번호에 맞게, 같은 분야라도 세부 직무·전공·경험이 서로 다르도록 다양하게 만든다.
- summary: 한 줄 요약(예: "식품공학 전공, 생산 품질관리 신입 희망")
- skills: 보유 기술·자격·도구 3~6개(짧은 명사)
- keywords: 희망 세부 직무 1~2개
- experiences: 구체적인 경험 문장 1~3개(각 80자 이내, 프로젝트·실습·업무 내용과 사용한 기술 포함). 경력이면 연차와 업무를 쓴다.
JSON 객체 하나만 출력한다."""

SCHEMA = {"type": "object", "additionalProperties": False, "required": ["summary", "skills", "keywords", "experiences"],
          "properties": {"summary": {"type": "string", "maxLength": 80},
                         "skills": {"type": "array", "items": {"type": "string", "maxLength": 30}, "minItems": 3, "maxItems": 6},
                         "keywords": {"type": "array", "items": {"type": "string", "maxLength": 30}, "minItems": 1, "maxItems": 2},
                         "experiences": {"type": "array", "items": {"type": "string", "maxLength": 120}, "minItems": 1,
                                         "maxItems": 3}}}


def seeds(per, seed):
    rng = random.Random(seed)
    out = []
    for cat in CATEGORIES:
        for level in ("신입", "경력"):
            for k in range(per):
                regions = rng.sample(REGIONS, rng.choice([0, 0, 1, 2, 3]))
                companies = rng.sample(COMPANY_TYPES, rng.choice([0, 0, 0, 1, 2]))
                extra = [c for c in rng.sample(CATEGORIES, 1) if c != cat] if rng.random() < 0.15 else []
                out.append({"id": f"t{len(out):04d}", "category": cat, "level": level, "variant": k,
                            "conditions": {"categories": [cat] + extra, "employmentTypes": [level] if rng.random() < 0.7 else [],
                                           "regions": regions, "companyTypes": companies}})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--per", type=int, default=14)
    ap.add_argument("--seed", type=int, default=20261027)
    ap.add_argument("--exclude", type=Path, help="평가 페르소나 파일 (같은 요약이면 뺀다)")
    ap.add_argument("--gpu-mem", type=float, default=0.85)
    a = ap.parse_args()
    os.environ.setdefault("HF_HUB_OFFLINE", "1")
    from vllm import LLM, SamplingParams
    from vllm.sampling_params import StructuredOutputsParams
    items = seeds(a.per, a.seed)
    llm = LLM(model=a.model, max_model_len=4096, gpu_memory_utilization=a.gpu_mem, seed=a.seed, limit_mm_per_prompt={"image": 0})
    # 요청마다 다른 시드를 준다. 같은 시드를 모든 요청에 주면 같은 씨앗끼리 같은 사람이 나온다(1차 실행: 336명 중 요약 97종).
    params = [SamplingParams(temperature=0.9, top_p=0.95, max_tokens=500, seed=a.seed + i,
                             structured_outputs=StructuredOutputsParams(json=SCHEMA)) for i in range(len(items))]
    msgs = [[{"role": "system", "content": PROMPT},
             {"role": "user", "content": f"직무 분야: {it['category']}\n경력 구분: {it['level']}\n변형 번호: {it['variant']}"}]
            for it in items]
    outs = llm.chat(msgs, params, use_tqdm=False)
    banned = set()
    if a.exclude and a.exclude.exists():
        banned = {p["summary"] for p in json.loads(a.exclude.read_text(encoding="utf-8"))}
    personas = []
    for it, o in zip(items, outs):
        try:
            got = json.loads(o.outputs[0].text)
        except json.JSONDecodeError:
            continue
        if got["summary"] in banned:
            continue
        personas.append({"id": it["id"], "summary": got["summary"], "conditions": it["conditions"],
                         "profile": {"skills": got["skills"], "keywords": got["keywords"], "experiences": got["experiences"]}})
    a.out.write_text(json.dumps(personas, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"[personas] {len(personas)}/{len(items)}", flush=True)


if __name__ == "__main__":
    main()
