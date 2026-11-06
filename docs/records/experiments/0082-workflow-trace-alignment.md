# EXP-0082: 지원 단계와 실제 Trace 호출 연결

- **상태:** 완료 (호출 연결 인덱스)
- **날짜:** 2026-10-28
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0078·0075, EXP-0081

## 1. 목적·질문

수집한 의미 단계195개를 실제 Playwright 호출과 연결하여 단일 행동·복합 행동·실패·승인 경계 단계를 구분할 수 있는가.

## 2. 가설

Trace의 wallTime/monotonicTime 기준과 기록된 단계 시작·종료 시각을 대조하면 없는 행동을 재구성하지 않고 실제 호출 후보를 좁힐 수 있다. 한 단계의 여러 입력·선택 호출을 단일 정답으로 승격하지 않도록 별도 검수를 요구해야 한다. 이 계획은 실제 연결 집계 실행 전에 기록한다.

## 3. 방법

- 기준선: WINS156개·HRDMS39개 의미 단계, 실패5개. Trace ZIP8개 무결성은 EXP-0081에서 확인했다. 단계별 호출 연결은 아직 검증하지 않았다.
- 변경 변수: 원본 단계와 Trace 호출을 연결하는 CPU 인덱스 도구.
- 고정 조건: 원본을 수정하지 않음, 입력·쿠키·선택값을 출력하지 않음, 인증/동의는 학습 행동에서 제외.
- 지표: 연결된 단일/복합 단계, 호출 없는 단계, 실패/경계/시간 모호 단계. 연결 수는 SFT 정답 수가 아니다.
- 검증: 합성 Trace에서 시간 기준 누락·호출 경계 겹침·실패·복합 동작을 검사한 뒤 비공개 실제 원본에 적용한다. 연결은 시각 상관 증거이며 입력 의도·필드 대응·저장 결과의 검수를 대신하지 않는다.

## 4. 환경

사용자 Windows PC, Python CPU, Playwright Trace v10, EXP-0081의 비공개 WINS·HRDMS 원본. 모델 호출·GPU 학습·외부 지원서 변경 없음.

## 5. 실행 절차

실행 위치는 `services/ai`, 원본은 EXP-0081의 비공개 폴더다. 출력은 Git 밖 새 디렉터리에만 생성한다.

```powershell
python -m modeling.question_navigation.workflow_trace_index --workflow <private>/wins-workflow.json --trace <private>/wins-chunk01.zip <private>/wins-chunk02.zip --out <private>/trace-index-v1/wins
python -m modeling.question_navigation.workflow_trace_index --workflow <private>/fis-workflow.json --trace <private>/fis-chunk01.zip <private>/fis-chunk02-transfer-failed.zip <private>/fis-chunk03.zip --out <private>/trace-index-v1/fis
python -m pytest tests/test_workflow_trace_index.py tests/test_outcome_dataset.py tests/test_demonstration_dataset.py tests/test_workflow_capture.py -q --tb=short
```

## 6. 결과

| 분류 | WINS | HRDMS |
| --- | ---: | ---: |
| 원본 단계 | 156 | 39 |
| 단일 호출 연결·검수 필요 | 102 | 14 |
| 복합 호출 연결·분리 검수 필요 | 27 | 3 |
| 조회만 관찰 | 10 | 1 |
| 인증·동의 경계 | 5 | 2 |
| 시간 경계 모호 | 11 | 14 |
| 조회로 기록됐지만 이동/클릭 포함 | 0 | 2 |
| 실패/미검증 | 1 | 3 |
| Trace 행동 호출 / 연결 호출 | 178 / 170 | 47 / 46 |

- 원본 실패5개 중 1개는 인증·동의 경계 분류에 포함된다. 서로 배타적인 분류의 합은 원본195단계다.
- 원본 workflow SHA: WINS `58e76afde262d0bac6ba3345894b4aee9965ab64cda3889a7a6950f11225471d`, HRDMS `3ce148b1073fe08bb5de648138db184a710a6c99df6744f3a6d117ba70f8cee2`. 실제 Trace 해시와 호출별 근거 키는 각 비공개 report/index에 있다.
- 시간 경계25개는 관찰된 호출 시작이 단계 시작보다 0.004~0.502ms 앞섰다. 정수 밀리초 wallTime/ISO와 소수 monotonicTime의 정밀도 차이가 가능한 설명이지만 전체 시계 동기화를 증명하지 못한다. 허용 오차를 늘려 자동 통과시키지 않았다.
- 최초 시험은 로컬 임시 디렉터리 생성 권한 오류로19개 setup 실패. 권한이 있는 실행 환경에서 재시도했고, 존재하지 않는 테스트 파일명1개를 제거한 뒤 관련86개 통과(0.72초). 신규 테스트19개를 포함하며 Ruff도 통과했다. 원본 실행 결과는 검증 도구의 처리 결과이며 모델 정확도가 아니다.
- 재사용한 압축 안전 검사 회귀 테스트 `tests/test_question_trace.py`도4개 통과(0.12초)했다.
- 이번 인덱스에서 생성한 학습 정답은0개다. EXP-0081의131개 예제·24개 확인 기록은 그대로다.

## 7. 해석

단계 이름만으로 학습 정답을 만들면 한 번의 fill에 실제 여러 칸 입력을 잘못 연결하거나 조회 단계의 클릭을 숨길 수 있었다. 시간 인덱스는 검수할 호출 후보를 줄이지만 의도·필드·승인·저장 결과의 일치를 확정하지 않는다. 단일116개·복합30개를 바로 정책 SFT 수에 더하지 않는다.

## 8. 한계·위협 요인

시계 기준과 실제 기록 구간이 맞지 않으면 연결을 거절한다. 기록되지 않은 외부 호출·사용자 개입을 추정해서 채우지 않는다. 자동 연결된 단계에도 사진/첨부 내용, 반복행 의미, 승인 자료 대응의 검수가 남는다.

## 9. 결론과 다음 행동

연결되지 않은 단계와 실패는 보존한다. 다음은 실제 관찰 화면과 자료 참조를 연결해 선택·첨부·반복행별로 검수하고, 복합 단계의 원자 호출마다 충분한 사전 관찰이 있었는지 확인하는 작업이다. 이 도구만으로 원본 단계를 학습 정답으로 바꾸거나 214를 완료 처리하지 않는다.
