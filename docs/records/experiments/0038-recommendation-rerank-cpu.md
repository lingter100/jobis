# EXP-0038: 증류 리랭커 CPU 경량화

- **상태:** 계획
- **날짜:** 2026-10-28 (시작) ~ YYYY-MM-DD (완료)
- **영역:** ai
- **관련:** EXP-0036·0037, ADR-0063·0065(제안), S15P31B103-213

## 1. 목적·질문

EXP-0037에서 LLM 재순위를 증류한 mini 리랭커(118M, 12층)는 품질 기준을 넘었다(nDCG@10 0.741, 기준 0.677). 그러나 후보 30개를 CPU에서 재순위하는 데 2.48초(p95)가 걸려 실시간 기준 0.3초를 넘지 못했다. 256토큰 + int8로도 0.70초였다.

서비스 서버는 CPU뿐이고 GPU 서버와 바로 연결되지 않는다(ADR-0065). 그래서 품질을 크게 잃지 않고 CPU 0.3초 안에 넣을 수 있으면 GPU 없이 AI 재순위를 서비스에 붙일 수 있다. 다음 세 가지를 함께 시험한다.

- **층 줄이기(layer dropping):** 12층 중 앞 6층만 남긴 학생을 같은 교사 점수로 증류한다. Sanh et al., "DistilBERT"(2019)가 교사의 층 일부로 학생을 초기화한 방식과 같은 계열이다.
- **입력 길이 256토큰:** 학습도 256토큰으로 한다. EXP-0037은 512토큰으로 학습했다.
- **ONNX 변환 + int8 동적 양자화(onnxruntime):** 서비스 환경에 이미 있는 onnxruntime 1.31(fastembed 의존성)을 쓴다. 새 의존성이 없다.

## 2. 가설

- 256토큰으로 학습한 12층 학생(S12-256)의 nDCG@10은 EXP-0037 S-mini(0.741)와 0.03 이내다.
- 6층 학생(S6-256)은 S12-256보다 nDCG@10이 낮지만, 기준 0.677 이상이다.
- ONNX int8의 순위는 원래 모델과 거의 같다(페르소나별 Spearman ≥ 0.95). CPU 시간은 6층 + 256토큰 + int8에서 후보 30개 p95 0.3초 이하다.

## 3. 방법

- **학습:** EXP-0037과 같은 학습 쌍(가상 구직자 336명, 32B 교사 점수 7,899쌍)과 손실(MSE + MarginMSE), 시드, 3 epoch를 쓴다. 바꾼 것은 둘이다.
  - S12-256: `cross-encoder/mmarco-mMiniLMv2-L12-H384-v1`, max_length 256
  - S6-256: 같은 모델의 앞 6층만 남긴 뒤 학습(`--keep-layers 6`), max_length 256
- **변환:** 학습한 모델을 ONNX로 내보내고 onnxruntime 동적 양자화(QInt8)를 적용한다. 로컬 CPU에서 한다.
- **평가:** EXP-0034~0037과 같은 평가 페르소나 12명과 후보 30개를 쓴다. 각 모델(fp32·ONNX int8)의 점수순 상위 10개를 비교한다.
  - 판정은 이전 판정을 재사용하고, 새 쌍만 같은 지침의 판정자(시스템 비공개)에게 받는다.
  - 비교 대상: B(현재 추천) 0.580, S-mini(EXP-0037) 0.741, S-bge 0.785
- **지표:**
  - nDCG@10, P@10
  - fp32 대비 int8 순위 상관(Spearman)
  - CPU 지연(로컬 PC, onnxruntime 기본 스레드, 후보 30개·15개, 20회, p50·p95)
  - 모델 파일 크기
- **판정 (실행 전 고정):**
  - nDCG@10 ≥ 0.677이고 후보 30개 CPU p95 ≤ 0.3초인 설정이 있으면, 서비스 재순위 단계 후보로 정한다. 이어서 서비스 연결 구현(EXP-0039로 서비스 내 측정)으로 간다.
  - 30개로 안 되고 15개에서만 되면, 15개 재순위로 같은 품질 기준을 다시 확인한다.
  - 둘 다 안 되면 CPU 경로를 접고 기록만 남긴다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 학습 | GPU 서버 H200 NVL Device0, torch 2.13.0+cu129, transformers 5.19.0 |
| 변환·지연·점수 | 로컬 PC CPU(14스레드), onnxruntime(서비스 환경과 같은 1.31 계열), torch CPU |
| 데이터 | EXP-0037과 같은 학습 쌍·평가 후보 |
| 시드 | 20261027 |

## 5. 실행 절차

```bash
# GPU
python train_reranker.py --candidates candidates_train.jsonl --scores scores_train_32b.jsonl \
  --model cross-encoder/mmarco-mMiniLMv2-L12-H384-v1 --max-length 256 --out ckpt/rerank-mini256
python train_reranker.py ... --keep-layers 6 --max-length 256 --out ckpt/rerank-mini6-256
# 로컬
python export_onnx.py --model <체크포인트> --out <폴더>        # ONNX + int8
python cpu_latency_onnx.py --model <폴더> --candidates candidates.jsonl
```

## 6. 결과

## 7. 해석

## 8. 한계·위협 요인

- EXP-0037과 같다(LLM 교사·판정자, 가상 구직자, 평가 페르소나 12명).
- CPU 지연은 로컬 PC 기준이다. EC2 CPU 사양으로는 서비스 연결 단계에서 다시 잰다.

## 9. 결론과 다음 행동
