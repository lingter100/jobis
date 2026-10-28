# EXP-0048: 원본 재사용과 전체 지원 양식 결과 검증

- **상태:** 진행 중
- **날짜:** 2026-10-28 (시작)
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0069, EXP-0045

## 1. 목적·질문

기존 의미 행동 요약에 원본의 문항·필드·입력·재조회 근거를 연결하고 새 실제 관찰을 보충하면, 전체 지원 업무의 결과 과제용 자료를 만들 수 있는가.

## 2. 가설

원본에는 기존 ZIP에서 생략한 전체 지원서 입력과 저장 근거가 있으므로 일부 재수집 없이 활용할 수 있다. 그러나 구역 텍스트의 유지와 개인 사실의 정확성은 다르며 모든 필드를 자동으로 검증 완료로 올릴 수는 없다.

## 3. 방법

- 비교 대상: 원본 ZIP의 요약 사례와 결과 과제별로 원본 대조한 자료.
- 바꾼 변수: 과제별 원문/필드/재조회 근거 연결 및 부족한 실제 관찰 보충.
- 고정 조건: 사용자 실제 자료·지원서 초안, 최종 제출 제외, 동일 지원 흐름 분할 유지.
- 지표: 과제별 수용/보류 수, 문항/필드 대응 근거, 저장 비교 결과, 전체 이력 범주 coverage, 원본 해시 검사, 개인정보 검사. 모델 정확도를 측정한 것으로 부르지 않는다.
- 표본: 기존 ZIP 3개 지원 흐름·6개 하위 작업·긍정 후보 25개/오류 5개를 출발점으로 한다. 메리츠 과거 전체 입력 기록과 현재 저장본을 우선 확인한다. 새 관찰 실패도 분모에 보존한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 사용자 Windows PC, CPU 검증 |
| 소프트웨어 | Python, 기존 Playwright MCP 로그인 브라우저 |
| 모델·체크포인트 | 추론·학습 없음. Codex 원문 검수 |
| 데이터 버전·해시 | 기존 ZIP e89ef2915f9236675039fc0e1700264bb930c06001a0544c62338afa5d856f8a |
| 시드 | 무작위 재분할 없음 |

## 5. 실행 절차

원문은 Git 밖 `Jobis/test-runs/214-outcome-20261028/`에 보관한다. `prepare_historical.py`는 2.7GB 로그 전체를 다시 읽지 않고 source index에 기록된 원본 바이트 구간을 읽는다. 스크립트 자체는 개인 자료 경로를 포함하므로 Git에 넣지 않았다.

```powershell
# services/ai. 아래 C:\private-run은 실제 비공개 실행 경로의 별칭이다.
python -m modeling.question_navigation.outcome_dataset --manifest C:\private-run\prepared\manifest.json --cases C:\private-run\prepared\cases.json --review C:\private-run\prepared\review.json --splits C:\private-run\prepared\splits.json --private-values C:\private-run\prepared\private-values.json --out C:\private-run\dataset-v1-verified
python -m pytest tests/test_outcome_dataset.py tests/test_workflow_capture.py tests/test_demonstration_dataset.py tests/test_question_navigation.py -q
python -m ruff check modeling/question_navigation/outcome_dataset.py modeling/question_navigation/workflow_capture.py tests/test_outcome_dataset.py tests/test_workflow_capture.py
```

## 6. 결과

| 조건 | 결과 | 해석 |
| --- | --- | --- |
| 기존 ZIP | 3개 흐름 / 6개 하위 작업 / 긍정 후보 25개 | 의미 행동 요약. 전체 필드 정답 아님 |
| 원본 재사용 + 실제 기록 | 수용 38개: 학습 예제 30개, 검증 기록 8개 | source_checked agent 검수. 독립 정확도 아님 |
| 학습 예제 과제 | 문항 2개(총 문항 4개), 필드 매핑 28개 | train 27 / dev 3 / test 0 |
| 원본 무결성 | sources 19개 모두 일치 | 파일 또는 명시한 로그 바이트 구간 |
| 신규 현대오토에버 | 8단계: completed 7 / failed 1 | PDF 첨부·답변 입력·임시저장·reload·재조회 |
| 신규 Trace | 7,609,810 bytes, 164개 항목 | before/after 각 51, frame-snapshot 77, screencast-frame 126 |
| 재조회 | 답변 987자 원문과 일치, 이력서 파일명 유지 | 첨부 바이너리 내려받기 비교는 미수행 |
| 권한 경계 | 동의 3개 false, 최종 제출 동작 없음 | 메리츠의 사용자 제출 완료 지원서는 읽기만 수행 |
| 보류 | 전화/주소 표시 정규화 2개, 미확인 숙련도 1개 | 값 일부 일치를 전체 값 일치로 올리지 않음 |
| 코드 검증 | 관련 52 tests passed (0.28s), Ruff 통과 | 합성 단위 시험 + 기존 회귀 |
| 새 기록기 실제 브라우저 시험 | 합성 로컬 양식 4단계, 입력·저장·reload·값 일치·Trace 보존 | 채용 사이트 실측과 구분 |

학습 예제 범주: 기본 8, 학력 8, 자격 3, 첨부 3, 자소서 6, 경력 해당 없음 1, 공인어학 해당 없음 1.
사진은 loaded 상태, 활동은 section_text 유지 기록에만 들어 있다. 이 두 범주는 입력 매핑 학습 정답이 아니다.
Careerlink/Greeting 플랫폼 분할을 고정했으며 같은 원본을 train/test로 나누지 않았다.

원본 결과 위치: 위 비공개 경로의 `live/autoever-workflow.json`, `live/autoever-outcome-trace.zip`, `prepared/`, `dataset-v1-verified/`, `recorder-integration-report.json`.
원본 Trace와 실제 개인 값은 Git에 포함하지 않았다.

- cases digest: `715f69be0b7d70bd59653a196aa79165a5c372f787d8d6a7968cf2374aaca3be`
- manifest digest: `d18979951b96594e0094709832f78b026f4d9b2bd432943b061066092bce9a8b`
- Trace SHA-256: `abef573edd8b6cbaffe3cb894c6aaa90ee68785291e7c079fc13a06dea433dd5`

### 발견·수정·실패 이력

1. 이름의 최초 문자열 검색이 계정 메뉴를 집었다. 실제 입력칸 위치로 근거를 교체했다.
2. 날짜 요약은 고등학교/대학교 라벨만 있어 시작/종료 구분이 안 됐다. 원본 편집창의 재학기간(시작일)/(종료일)과 학교 구역을 찾아 연결했다.
3. `observed_equal`을 입력으로 주는 후보는 정답 누출이다. 저장 비교는 결정적 검증 기록으로 분리했다.
4. readonly 이름/우편번호는 fill이 아니라 verify_existing으로 구분했다. 타사 숙련도 평가를 메리츠 사실로 사용하는 후보도 제거했다.
5. 신규 진단에서 잘못된 XPath 표기로 읽기가 실패했다. 원본 오류를 보존했고 실제 before/after 시각이 없는 단계는 만들지 않았다.
6. 기본 headless shell이 설치되지 않아 첫 브라우저 준비가 실패했다. 설치된 Chrome channel의 별도 headless 컨텍스트로 실행했다.
7. Windows 제한 환경의 비동기 테스트가 20개 통과 후 멈춰 중단했다. 동일 테스트를 정상 실행 권한으로 다시 실행해 통과했다.
8. 합성 통합 시험 첫 실행은 HTML charset 누락으로 한글 버튼을 찾지 못해 TimeoutError가 발생했다. 실패 Trace를 보존하고 charset=utf-8 수정 후 새 경로에서 통과했다.

## 7. 해석

과거 클릭을 모두 다시 재현하지 않아도 원본과 실제 값·문항·필드를 대조해 일부 자료를 재사용할 수 있다.
새 실행은 의미 단계 기록과 Trace를 동시에 남겨 당시 화면/행동/결과를 추적할 수 있었다.
저장 버튼을 누른 사실만으로 성공 처리하지 않고 재조회 값을 비교했다. 실패를 포함한 원본과 정제한 학습 예제는 분리한다.

## 8. 한계·위협 요인

- 한 사용자·두 플랫폼의 작은 초기 자료다. 학생 모델을 학습하거나 정확도·일반화·속도 개선을 측정하지 않았다.
- 원본 재사용 기록과 새 Trace는 생성 시점/기록 방식이 다르다. 과거 모든 작업을 새 Trace로 녹화했다고 주장하지 않는다.
- 사진 표시만으로 동일인 사진 또는 원본 이미지 일치를 증명하지 않는다. 첨부명 유지도 서버 파일 바이너리 일치와 다르다.
- 경력/공인어학은 해당 없음 사례뿐이다. 활동 반복행의 모든 세부 값·사진 매핑·다른 조건부 분기는 아직 보충해야 한다.
- 실제 Trace의 fill과 read가 서로 다른 selector 표기를 사용했다. 기존 엄격한 시연 변환기에 맞춘 클릭 정책 학습 예제로 자동 승격하지 않았다. 새 수집에서는 같은 Locator를 입력과 재조회에 재사용한다.
- 검수 체크와 원본 hash는 의미·권한 판단을 대신하지 않는다. 자체 agent 검수를 독립 사람 정답으로 표현하지 않는다.

## 9. 결론과 다음 행동

초기 결과 자료와 재사용 가능한 기록기·CPU 검증기는 구현·시험했다. 214 전체 완료는 아니다.
다음은 원본의 활동 반복행·사진/첨부 실체 검증을 보완하고, 새 사이트 실행을 처음부터 같은 Locator로 기록해 행동 예제를 추가하는 것이다.
누적 자료를 동일 기준으로 검수한 뒤 기본/학습 모델 평가와 학습 필요성을 판단한다. GPU 학습은 실행하지 않았다.
기능별 커밋·push는 하되 전체 완료 전 develop 병합·배포와 Jira 완료 처리를 하지 않는다.
