# EXP-0104: 제품 관찰과 중앙 자료의 모델 매칭 연결 검증

- **상태:** 완료 (연결·합성 평가, 제품 승격 보류)
- **날짜:** 2026-10-31
- **영역:** ai · api · web
- **관련:** S15P31B103-214, ADR-0099, EXP-0092·0103·0105

## 1. 목적·질문

제품의 실제 PC 관찰과 중앙 자료로 모델 제안을 받을 수 있는지 확인한다. 기존 suggestBindings는 동일 문구/유일한 파일 규칙이며 의미 모델이 연결되지 않았다. 합성 문항 표현을 바꾼 기준 입력에서 자동 제안 개수를 기록한다.

## 2. 가설

타입·분량·원본 버전 검증을 모델 밖에 유지하면 모델 제안을 추가해도 답변/파일 원문과 승인 경계를 보존할 수 있다. 연결 성공과 모델 정답률은 다르다. 가짜 모델 응답으로 계약을 시험한 결과를 AI 정확도라고 하지 않는다.

## 3. 방법

- 비교 대상: 현재 동일 문구 제안, 새 내부 모델 제안 경로. 실제 C0/C1 비교는 원문 동결과 Device0 점검 후 별도 기록.
- 바꾼 변수: 제품 관찰/중앙 후보를 기존 자료 선택 프롬프트·짧은 참조로 전달하는 연결.
- 고정: 실제 저장된 답변·파일·회사/직무 범위, 기존 평가 파일, 원본 복사 실행기.
- 지표: 권한·자료 변경·다른 ID·잘못된 파일·분량 초과 차단, 원문 미전송, HTTP/UI 연결, 이후 실제 정답/누락/오선택/지연.
- CPU 계약 시험은 합성 자료만 사용한다. 모델 학습/추론 수와 분리한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows 로컬 CPU/Chromium, 공유 H200 NVL Device0 순차 추론 |
| 소프트웨어 | Python 3.12.14 로컬, Java 21.0.12.1, MySQL 8.0.46 격리 DB, 기존 vLLM 환경 |
| 모델·체크포인트 | Qwen3.5-4B 기본 모델, EXP-0092 C1 396×3 LoRA 결합 모델 |
| 데이터 버전·해시 | 기존 test 80 원문 SHA256 `73db0861ef1ed1a55c959e4923599b905233299c7995f0b964e3b0af58d31dc3`; 제품 변환 `99ae6402e9844bcaa9bdda41ba7c48d55d7123a759a07dd2d158d6f53b2e6c47` |
| 시드 | 214, temperature 0, thinking false, 최대 출력 128 token |

## 5. 실행 절차

```bash
# services/ai, 원문은 기존 로컬 평가 자료 경로
python -m modeling.form_agent.product_evaluate --source <dataset-v3> --data <new-data-path>
python -m modeling.form_agent.product_evaluate --data <new-data-path> --out <new-result-path> --endpoint http://127.0.0.1:8893/v1 --model-ref <verified-checkpoint>
python -m pytest -q tests/ai/test_material_match_router.py tests/test_dom_semantic_selection.py tests/test_dom_selection_training.py tests/test_selection_augmentation.py tests/test_dom_selection_replay.py
# services/api
mvn -q test
# apps/web: 로컬 API는 격리 MySQL, AI 응답은 시험 서버의 합성 응답
JOBIS_TEST_MATERIALS=1 JOBIS_TEST_NEXT_STEP=1 JOBIS_TEST_MODEL_SUGGESTION=1 node tests/personal/cover-letter-browser.mjs
```

GPU API는 loopback, 동시 시퀀스 1, BF16, eager, 컨텍스트 8192, Device0 메모리 비율 0.10. 기본→C1 순서로 띄우고 이번 실행의 프로세스 그룹만 종료했다. 학습은 이 실험에서 수행하지 않았다. 원문 변환을 두 모델 실행 전에 고정했다. 파일 `run.py`와 요청·응답/메모리 원본은 Git 밖 결과 폴더에 보존했다.

## 6. 결과

| 조건 | 기본 4B | C1 LoRA 4B |
| --- | ---: | ---: |
| 전체 합성 사례 정답 | 54/80 (67.5%) | 74/80 (92.5%) |
| 실제 모델 호출에서 정답 | 46/72 (63.89%) | 66/72 (91.67%) |
| 후보 없음으로 모델 미호출 | 8 | 8 |
| 잘못된 자료 선택 | 15 | 2 |
| 있는 자료를 보류(누락) | 11 | 4 |
| 적절한 보류(후보 없음 포함) | 33/48 | 46/48 |
| 모델/계약 오류 | 0 | 0 |
| 문항당 p50 / p95 | 0.237 / 0.272초 | 0.234 / 0.271초 |
| Device0 최대 사용량(2~3초 표본) | 14,281MiB (13.95GiB) | 14,281MiB (13.95GiB) |

규칙만의 변경 전 표현이 다른 합성 문항은 제안 0개, 모델 호출 0회였다. 변경 후 실제 로컬 웹→중앙→합성 내부 응답→승인→PC 입력·다음 단계·영수증 조회는 21항목 통과했다. 이 HTTP 시험의 모델 응답은 stub이며 위 GPU 정확도와 별도다. 실제 답변 공백/줄바꿈·사진 바이트 보존, 제안만으로 실행 승인되지 않음, 철회·탈퇴 후 차단을 확인했다. 화면도 확인했다.

회귀: API 전체 336개(실패/오류/건너뜀 0), AI 관련 28개, PC 관련 62개, 웹 65개 통과. 웹 타입/린트, 변경 Python 린트 통과. 최초 제한 환경에서는 Python socketpair 대기와 Java `Unable to establish loopback connection`/`Permission denied: connect`가 발생했다. 코드 문제로 숨기지 않고 실패 로그를 보존했으며 정상 로컬 연결 환경에서 재실행했다.

원본 결과: `test-runs/214-product-match-20261031/{data-v1,results}`, `214-product-match-{api-all-final,ai-final,pc,web,http}-20261031.log`, `214-product-match-http-20261031-fields.png`. 모두 저장소 바깥 작업 폴더다. HTTP 출력의 기존 기본 DB 이름은 H2였지만 실제 API 시작 로그는 MySQL 8.0.46이며, 오해를 막기 위해 시험 보고서의 기본 표기를 수정했다. 최초 원본 출력은 보존했다.

후속 UI 표시 보완 후 격리 MySQL 이름을 명시한 HTTP 21항목을 다시 통과했다(`214-product-match-tag-20261031.log`). AI가 고른 칸의 확인 안내, 직접 고른 자료 보존, 승인 전 원문 확인과 결과 화면을 `214-product-match-tag-20261031-fields.png`에서 확인했다. 이 화면 시험도 내부 응답 stub이며 GPU 실제 모델 시험과 구분한다.

## 7. 해석

학습 효과는 있다. 같은 시험 문제에서 잘못된 선택이 15→2로 줄었다. 그러나 2건이 남아 있으므로, 더 높은 총점만 보고 무인 입력을 허용하지 않는다. ‘80개 중 74개’에는 후보 자체가 없어 모델을 부르지 않은 8개도 포함된다. 모델 능력은 66/72를 함께 봐야 한다. 관찰을 실제 요소에 연결하는 실행 검증은 별도의 HTTP/브라우저 시험으로 확인했다.

기존 C0는 첫 LoRA 후보 이름이었고 이번 base는 훈련 전 기본 가중치다. 이름을 섞어 이전 76/80과 이번 54/80을 모델 회귀로 단정하지 않는다. C1의 이전 풍부한 관찰 형식 77/80과 이번 제품 최소 설명 74/80도 같은 입력 형식이 아니다. 제품 입력 형식에 맞춘 보강이 필요한 근거다.

## 8. 한계·위협 요인

합성 문항 의미 선택만 평가했다. 실제 채용 사이트 성공률·문항 발견률·전체 폼 완료율·파일 저장률이 아니다. 중앙 후보 필터를 재현한 평가도 아니므로 실제 서비스와 동일한 후보 수라고 말할 수 없다. GPU 비교는 FastAPI 내부 경로를 ASGI로 통과하고 실제 로컬 vLLM HTTP를 호출했지만 EC2→GPU 운영망/지연은 포함하지 않는다. 배치 8칸의 실제 지연과 반복 이력의 행 구분은 추가 평가가 필요하다. 평가 80건은 오래 사용한 고정 회귀 세트여서 신규 독립 평가로 소개하지 않는다. GPU 표본 최대값은 연속 하드웨어 계측의 절대 최대가 아니다.

## 9. 결론과 다음 행동

제품 의미 제안 연결은 완료했고 기본 비활성 상태로 유지한다. C1을 자동 입력의 신뢰 가능한 판단자로 승격하지 않는다. EXP-0105에서 기존 train/dev만 제품 형식·후보 순서로 보강하고 실제 LoRA를 비교한다. 학습량·데이터 표현을 함께 바꾸는 탐색 실험임을 명시한다. 기능 전체의 반복 행/실제 임시저장·재조회는 남아 있어 develop 병합·개발 배포는 하지 않았다. 평가 후 Device0 0MiB, 우리 프로세스 종료를 확인했다.
