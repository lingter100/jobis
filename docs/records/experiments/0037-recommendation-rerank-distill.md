# EXP-0037: LLM 재순위의 CPU 리랭커 증류

- **상태:** 계획
- **날짜:** 2026-10-27 (시작) ~ YYYY-MM-DD (완료)
- **영역:** ai
- **관련:** EXP-0036, ADR-0063·0065(제안), S15P31B103-213

## 1. 목적·질문

EXP-0036에서 LLM 재순위는 현재 추천의 nDCG@10을 크게 올렸다.

| 방식 | nDCG@10 |
| --- | --- |
| 현재 추천 B | 0.580 |
| Qwen3-VL-8B 재순위 | 0.752 |
| Qwen3-VL-32B 재순위 | 0.816 |

그러나 LLM은 GPU 서버에서만 돈다. GPU 서버에서 서비스 서버(EC2)로 HTTPS가 막혀 있어 바로 연결할 수 없다(ADR-0065).

LLM의 순위 판단을 **CPU에서 도는 작은 리랭커(크로스 인코더)로 증류**하면, GPU 없이 LLM 재순위 품질의 대부분을 얻을 수 있는가를 본다. 근거는 다음과 같다.

- 순위 증류: Hofstätter et al., "Improving Efficient Neural Ranking Models with Cross-Architecture Knowledge Distillation", arXiv 2010.02666 (MarginMSE)
- LLM 재순위 증류: Sun et al., "Is ChatGPT Good at Search? Investigating LLMs as Re-Ranking Agents"(RankGPT), EMNLP 2023 — LLM 순위를 작은 모델로 증류

## 2. 가설

- 증류한 리랭커는 학습 없는 리랭커(같은 모델)보다 nDCG@10이 높다. 학습 없는 다국어 리랭커는 일반 검색으로 학습돼서 "구직자 경험 ↔ 공고 요건" 판단을 모른다.
- 증류한 리랭커 중 하나 이상이 8B 교사 재순위 품질의 90%(nDCG@10 ≥ 0.677) 이상이고, 현재 추천 B보다 0.05 이상 높다.
- 후보 30개 재순위 CPU 시간은 작은 모델(mMiniLM, 118M) 기준 0.3초 이내다.

## 3. 방법

- **학습 데이터 (합성, 실제 사용자 자료 없음):**
  - 가상 구직자 336명을 GPU의 Qwen3-VL-32B로 만든다(`gen_personas.py`).
  - 씨앗은 직무 분야 12 × 신입/경력 2 × 14명이다. 지역·기업 형태 조건은 시드 20261027로 무작위로 붙인다.
  - 평가 페르소나 12명(`personas.json`)과 겹치지 않게 이름·문장을 따로 만든다.
  - 구직자마다 현재 추천(B, EXP-0035 코드)의 상위 30개 후보를 뽑는다.
  - 교사 Qwen3-VL-32B가 `rerank_llm.py`와 같은 프롬프트로 0~10점을 매긴다.
  - 구직자 기준 90%는 학습, 10%는 검증(모델 선택)으로 나눈다.
- **학생 리랭커(크로스 인코더):**
  - S-mini: `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`(다국어, 118M)
  - S-bge: `BAAI/bge-reranker-v2-m3`(다국어, 568M)
  - 입력은 질의(구직자 요약·조건·기술·경험)와 문서(공고 요약)다. 최대 512 토큰이다.
  - 손실은 교사 점수/10에 대한 MSE와, 같은 구직자 안 쌍의 점수 차이를 맞추는 MarginMSE의 합이다.
  - 학습률 2e-5, 3 epoch, 시드 20261027. 검증 nDCG가 가장 높은 epoch를 쓴다.
- **비교 (평가 페르소나 12명, EXP-0036과 같은 후보 30개):**
  - B: 현재 추천
  - L_8b, L_32b: LLM 재순위(교사)
  - Z-mini, Z-bge: 학습 없는 리랭커
  - S-mini, S-bge: 증류한 리랭커
- **판정:** EXP-0034~0036 판정을 재사용한다. 새로 상위 10개에 들어온 쌍만 같은 지침의 판정자(Claude, 시스템 비공개)에게 받는다.
- **지표:**
  - nDCG@10, P@10. 이상적 순위는 판정한 모든 쌍 기준이다.
  - 교사와의 순위 상관(Spearman)
  - 후보 30개 재순위 CPU 시간. 로컬 PC CPU에서 20회 반복해 p50·p95를 잰다. EC2 CPU는 다를 수 있다.
  - 모델 크기
- **판정 기준 (실행 전 고정):**
  - 증류 리랭커가 nDCG@10 ≥ 0.677(8B 교사의 90%)이고, B보다 +0.05 이상이며, CPU p95 ≤ 0.3초면 서비스 연결 후보로 정한다. ADR-0065의 선택지 C를 증류 모델로 갱신한다.
  - 하나도 넘지 못하면 기록만 남긴다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 생성·교사·학습 | GPU 서버 H200 NVL Device0, vLLM 0.32.0, torch 2.13.0+cu129, transformers 5.19.0 |
| 후보 생성·지연 측정 | 로컬 PC CPU, 2026-10-26 수집 DB 사본(EXP-0034와 같음) |
| 시드 | 20261027 |

## 5. 실행 절차

```bash
# GPU: 가상 구직자 생성
python gen_personas.py --model Qwen/Qwen3-VL-32B-Instruct --out personas_train.json
# 로컬: 후보 30개
COLLECTOR_DB_PATH=<DB 사본> PYTHONPATH=. uv run python notebooks/recommend_eval/run_eval.py --out <폴더> --candidates 30 --personas personas_train.json
# GPU: 교사 점수 → 학생 학습 → 평가 후보 점수
python rerank_llm.py --candidates candidates_train.jsonl --model Qwen/Qwen3-VL-32B-Instruct --out scores_train_32b.jsonl --gpu-mem 0.85
python train_reranker.py --candidates candidates_train.jsonl --scores scores_train_32b.jsonl --model <학생> --out ckpt/<이름>
# 로컬: 평가·지연
```

## 6. 결과

## 7. 해석

## 8. 한계·위협 요인

- 교사·판정자 모두 LLM이다. 판정자(Claude)와 교사(Qwen)는 다른 모델이지만, LLM 기준에 맞춰진 학생이라는 한계가 있다. 사람 판정 교차 확인이 필요하다.
- 가상 구직자는 실제 사용자 분포와 다를 수 있다.
- 평가 페르소나는 12명이다.

## 9. 결론과 다음 행동
