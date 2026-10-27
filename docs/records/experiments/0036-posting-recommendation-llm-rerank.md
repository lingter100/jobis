# EXP-0036: 맞춤 추천 LLM 재순위

- **상태:** 계획
- **날짜:** 2026-10-27 (시작) ~ YYYY-MM-DD (완료)
- **영역:** ai
- **관련:** EXP-0034·0035, ADR-0063(제안), S15P31B103-213

## 1. 목적·질문

현재 추천(EXP-0035 B2)은 조건 거르기와 키워드·임베딩·기술 일치 점수로 순위를 매긴다. 이 방식은 공고 내용을 "읽고 판단"하지 않는다. 그래서 키워드만 겹치는 공고(직무 분류 오류로 들어온 청소·시설 공고 등)가 올라오고, 표현이 다른 맞는 공고는 놓친다(EXP-0034 실패 분석).

추천 시스템에서 흔히 쓰는 "후보 고르기 → 재순위" 2단계를 시험한다. 질문은 이것이다. 상위 30개 후보를 오픈 LLM이 구직자 경험과 공고 요건을 읽고 0~10점으로 다시 판정하면, 상위 10개의 관련도가 오르는가. 그리고 그 비용(GPU 시간)은 실시간 응답에 쓸 수 있는 수준인가.

## 2. 가설

- LLM 점수 순위(L)의 nDCG@10과 P@10은 B2보다 높다. 특히 B2가 약했던 p06(직무 분류 오류)·p10에서 오른다.
- 32B가 8B보다 높지만 차이는 작다(판정 과제는 원문 이해가 중심이다).
- 페르소나 하나(후보 30개)의 GPU 판정 시간은 8B 기준 수 초 이내다.

## 3. 방법

- 후보: EXP-0035 코드(B2)의 페르소나별 상위 30개 공고. 페르소나 12명은 EXP-0034와 같다.
- 재순위 모델: GPU 서버의 Qwen3-VL-8B-Instruct, Qwen3-VL-32B-Instruct. 이미지 없이 글만 쓰고, 상용 API가 아니다.
  - 입력: 구직자 요약·조건·기술·경험, 공고 요약(회사·제목·직무·분류·고용 형태·근무지·자격요건 8개·우대사항 5개). 판정자에게 준 것과 같은 정보다.
  - 출력: JSON(score 0~10, reason 한 문장, evidence 공고 문장 그대로). temperature 0, 구조화 출력.
  - 프롬프트는 `rerank_llm.py`의 PROMPT로, 실행 전에 고정한다.
- 순위:
  - L: LLM 점수 내림차순, 같으면 원래 순위
  - F: 원래 순위와 LLM 순위의 RRF(k=60)
  - 각각 상위 10개를 평가한다.
- 판정: EXP-0034·0035 판정(Claude 판정자, 시스템 비공개)을 재사용한다. 새로 상위 10개에 들어온 쌍만 같은 지침의 판정자에게 받는다. 재순위 모델(Qwen)과 판정자(Claude)는 서로 다른 모델이다.
- 지표: P@10, nDCG@10(이상적 순위는 판정한 모든 쌍 기준), 확인된 조건 위반 비율, 페르소나당 GPU 판정 시간, evidence가 공고 요약에 실제로 있는 비율
- 판정(실행 전 고정):
  - L 또는 F의 nDCG@10이 B2보다 0.03 이상 높으면, 2단계 재순위를 서비스 후보로 정한다.
  - 이어서 실시간 GPU 호출 구조를 ADR로 제안한다(팀 합의 필요).
  - 아니면 재순위를 넣지 않고 기록만 남긴다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 후보 생성 | 로컬 CPU, 2026-10-26 수집 DB 사본(EXP-0034와 같음) |
| 재순위 | GPU 서버 H200 NVL Device0, vLLM 0.32.0 |
| 모델 | Qwen/Qwen3-VL-8B-Instruct, Qwen/Qwen3-VL-32B-Instruct (서버 캐시) |

## 5. 실행 절차

```bash
cd services/ai
COLLECTOR_DB_PATH=<수집 DB 사본> PYTHONPATH=. uv run python notebooks/recommend_eval/run_eval.py --out <폴더> --candidates 30
# GPU 서버
python rerank_llm.py --candidates candidates.jsonl --model Qwen/Qwen3-VL-8B-Instruct --out scores_8b.jsonl
python rerank_llm.py --candidates candidates.jsonl --model Qwen/Qwen3-VL-32B-Instruct --out scores_32b.jsonl --gpu-mem 0.85
# 로컬: 판정 합친 뒤
COLLECTOR_DB_PATH=<수집 DB 사본> PYTHONPATH=. uv run python notebooks/recommend_eval/run_eval.py --out <폴더> --rerank scores_8b.jsonl scores_32b.jsonl --score
```

## 6. 결과

## 7. 해석

## 8. 한계·위협 요인

- EXP-0034와 같다(가상 페르소나·Claude 판정자·검수 전 분석 값).
- 공고 요약(요건 8개·우대 5개)만 보고 판정한다. 원문 전체를 보지 않는다.
- 판정 자료는 EXP-0034에서 이미 쓴 것이라 페르소나가 12명뿐이다.

## 9. 결론과 다음 행동
