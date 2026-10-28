# EXP-0039: AI 정밀 추천 리랭커 int8 품질·지연

- **상태:** 계획
- **날짜:** 2026-10-28 (시작) ~ YYYY-MM-DD (완료)
- **영역:** ai
- **관련:** EXP-0037·0038, ADR-0063·0065(제안), S15P31B103-213

## 1. 목적·질문

EXP-0038에서 CPU 실시간(0.3초) 재순위는 접었다. 대신 사용자가 "AI 정밀 추천"을 눌렀을 때 몇 초 기다리는 방식이라면 512토큰 증류 리랭커(S-mini, nDCG@10 0.741)를 CPU에서 쓸 수 있다.

서비스에 넣으려면 두 가지를 확인해야 한다.

- ONNX int8로 바꿔 서비스 환경(onnxruntime + tokenizers, 새 의존성 없음)에서 돌려도 품질이 유지되는가
- 그때 CPU 시간이 버튼 응답으로 받아들일 수 있는 범위인가

## 2. 가설

- S-mini 512 ONNX int8의 nDCG@10은 fp32(0.741)와 0.02 이내다.
- 후보 30개 CPU 시간(onnxruntime)은 p95 3초 이하다.

## 3. 방법

- 모델: EXP-0037의 `ckpt/rerank-mini`(12층, 512토큰 학습)를 `export_onnx.py`로 ONNX fp32와 int8로 변환한다.
- 품질: EXP-0034~0038과 같은 평가 페르소나 12명과 후보 30개를 쓴다. `cpu_latency_onnx.py --max-length 512 --scores-out`으로 점수를 매긴다.
  - 판정은 이전 판정을 재사용하고, 새 쌍만 같은 지침의 판정자(시스템 비공개)에게 받는다. 채점 기준일은 2026-10-27로 고정한다.
- 지연: 로컬 PC CPU, onnxruntime 기본 설정, 후보 30개와 20개, 20회, p50·p95를 잰다.
- 판정(실행 전 고정): int8 nDCG@10 ≥ 0.721이고 후보 30개 p95 ≤ 3초면 "AI 정밀 추천" 버튼의 리랭커로 정하고 서비스 연결로 간다. 아니면 fp32 또는 후보 20개를 같은 기준으로 확인하고, 그래도 안 되면 GPU 작업자안(ADR-0065 B)만 남긴다.

## 4. 환경

로컬 PC CPU(14스레드), services/ai 환경의 onnxruntime 1.31·tokenizers 0.23, 변환은 torch·onnx(별도 일회성 환경).

## 5. 실행 절차

```bash
python export_onnx.py --model ckpt/rerank-mini --out onnx/rerank-mini
uv run python notebooks/recommend_eval/cpu_latency_onnx.py --model onnx/rerank-mini --file model.int8.onnx \
  --max-length 512 --candidates candidates.jsonl --scores-out scores_qmini512.jsonl
```

## 6. 결과

## 7. 해석

## 8. 한계·위협 요인

- EXP-0037·0038과 같다(LLM 교사·판정자, 가상 구직자, 평가 12명, 로컬 CPU 기준).

## 9. 결론과 다음 행동
