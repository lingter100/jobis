# EXP-0165: 자연어 추천 질의 해석의 규칙과 GPU 모델 프롬프트 비교

- **상태:** 계획
- **날짜:** 2026-11-08 (시작) ~ YYYY-MM-DD (완료)
- **영역:** ai
- **관련:** S15P31B103-331, ADR-0147, `services/ai/app/nl_query.py`, `services/ai/scripts/nl_query_worker.py`, `services/ai/scripts/nl_query_eval.py`

## 1. 목적·질문

맞춤 추천의 "문장으로 찾기"는 규칙 해석(`app/nl_query.py`)을 항상 만들고, GPU 작업자가 붙어 있으면 모델 해석(Qwen3-VL-8B-Instruct, 구조화 출력)을 쓴다(ADR-0147).

2026-11-06 GPU 시험 10문장에서 모델이 생산관리·간호사·영상 편집처럼 IT가 아닌 문장도 `IT·인터넷`으로 분류하는 쏠림이 보였다. 그 밖에도 근거 없는 기업형태(간호사 → 기타기업)와 고용형태(프리랜서 경험 → 인턴)를 채웠다.

이 실험의 질문은 셋이다.
1. 어느 해석이 조건(직무 분야·고용형태·기업형태·지역)을 더 정확히 뽑는가?
2. 분야 정의를 넣은 프롬프트(v2)가 쏠림을 줄이는가?
3. 운영 기본값을 무엇으로 둘 것인가?

## 2. 가설

- H1: 현재 프롬프트(v1)는 직무 분야 정밀도가 규칙보다 낮다. 정답에 없는 `IT·인터넷` 예측이 5문장 이상 나온다.
- H2: v2는 v1보다 전체 F1과 문장 완전 일치율이 높다. 정답에 없는 `IT·인터넷` 예측은 2문장 이하다.
- H3: v2는 규칙보다 직무 분야 재현율이 높다. 규칙은 사전에 없는 말("PD 지망생", "계리", "원화")을 놓친다.
- H4: "모델 값 + 모델이 비운 칸만 규칙으로 채우기"(hybrid)는 같은 모델 단독보다 재현율이 높고 정밀도 손실은 작다.

## 3. 방법

- **비교 대상:**
  - rule: 규칙 해석
  - model-v1: 현재 운영 프롬프트
  - model-v2: 분야 정의, 근거 없으면 비우기, 예시 2개 추가
  - hybrid-v1, hybrid-v2: 모델 값을 쓰고, 모델이 비운 칸만 규칙 값으로 채움
- **바꾼 변수:** 해석 방식, 프롬프트
- **고정한 조건:**
  - 같은 모델(`Qwen/Qwen3-VL-8B-Instruct`)
  - temperature 0, 화면 선택지 enum 구조화 출력(xgrammar), max_tokens 400, 이미지 없음
- **평가 문장:** 합성 구직 질의 60문장 (`nl_eval_v1.jsonl`)
  - Claude가 2026-11-08에 작성하고 정답도 붙였다. 사람이 독립 검수한 gold가 아니다.
  - 분야 12개를 모두 포함하고 IT가 아닌 문장이 대부분이다. 조건이 없는 문장과 "신입이나 경력"처럼 둘 다인 문장도 넣었다.
  - 문장만으로 두 값이 모두 타당한 경우(예: 반도체 공정 → 연구개발·설계/생산·제조)는 `alt`에 적는다. `alt` 값은 예측해도 맞음·틀림으로 세지 않는다.
  - v2 예시 문장은 평가 문장과 겹치지 않게 따로 만들었다.
- **지표:**
  - 칸별·전체 micro 정밀도·재현율·F1
  - 문장 완전 일치(4칸 모두 일치, `alt` 제외)
  - 정답·`alt`에 없는 `IT·인터넷` 예측 문장 수
  - 문장당 해석 시간(p50·최대, 모델만)
- **표본 수:** 60문장. 문장당 1회(결정적 디코딩).
- **채택 기준:**
  - 전체 F1과 완전 일치율이 가장 높은 방식을 운영 기본값으로 둔다.
  - 차이가 2문장 이하로 작으면, 쏠림 수가 적고 GPU 없이도 같은 동작을 하는 쪽을 고른다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | SSAFY GPU 서버 Device0 (H200 NVL), gpu-mem 0.22 |
| 소프트웨어 | vLLM(`~/jobis-gpu/envs/vllm`), 구조화 출력 xgrammar |
| 모델·체크포인트 | `Qwen/Qwen3-VL-8B-Instruct` (HF 캐시, 오프라인) |
| 데이터 버전·해시 | `nl_eval_v1.jsonl` 60행, SHA-256 `ef95a705c7fdd87779e9cf0324921b3f3d336e964dd4dcfe9308fcd4f2257279` (Git 밖: `Desktop/공고분석_자율개선/nl_eval/`) |
| 시드 | 결정적(temperature 0) |

## 5. 실행 절차

```bash
# GPU (~/jobis-gpu, Device0만)
CUDA_VISIBLE_DEVICES=GPU-f5fc89b4-6604-73d7-8d8a-b8840acf53a0 HF_HUB_OFFLINE=1   python nl_query_eval.py predict --data data/nl_eval/nl_eval_v1.jsonl --out data/nl_eval/preds_v1v2.jsonl --prompts v1 v2
# 로컬 (services/ai)
python scripts/nl_query_eval.py score --data <nl_eval_v1.jsonl> --preds <preds_v1v2.jsonl> --errors model-v2 rule
```

## 6. 결과

(실행 후 기록)

## 7. 해석

## 8. 한계·위협 요인

## 9. 결론과 다음 행동
