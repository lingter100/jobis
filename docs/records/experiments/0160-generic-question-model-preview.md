# EXP-0160: 범용 문항 수집과 로컬 작업 화면 연결 검증

- **상태:** 로컬·모델 검증 완료, 서비스 연결 검증 별도
- **날짜:** 2026-11-06
- **영역:** desktop
- **관련:** S15P31B103-214, ADR-0145, EXP-0159

## 1. 목적·질문

실행 전 계획(2026-11-06): 기존 모델·PC 앱으로 LG 외 지원 양식의 문항 원문을 읽고 중앙 저장·웹 재사용할 수 있는지 확인한다. 사용자 PC를 점유하지 않는 화면 확인 기능이 인증 화면과 다른 계정 정보를 노출하지 않는지도 확인한다.

## 2. 가설

기존 DOM 관찰과 4B의 구조화된 판단을 재사용하면 별도 사이트 전용 추출기 없이 문항 입력칸을 선택할 수 있다. 다만 행동 학습의 성능이 문항 분류 성능과 같지는 않으므로 실제 출력의 누락·오선택을 측정한다. 문항 원문은 모델 생성이 아닌 관찰 요소에서 가져와 변형을 막는다.

## 3. 방법

- 비교 대상(기준선 포함): 기존 HEAD 2a271a47의 LG-only PC 수집 계약과 새 generic-question 계약. 기준선은 코드 경로 확인이며 기존 방식의 측정하지 않은 처리 시간을 만들어 쓰지 않는다.
- 바꾼 변수: 읽기 전용 모델 프롬프트·스키마, PC 수집 분기, 중앙 결과 검증·저장, 웹 공통 진입점, 로컬 미리보기.
- 고정한 조건: 기존 GPU 체크포인트/슬롯/추론 서버, 회원·직무 workspace, 기존 로그인 저장 방식. 신규 학습 없음.
- 지표 정의: 문항 ref 정답/누락/오선택, 원문 일치, 허용되지 않은 쓰기 0, 다른 계정·만료 실행권 차단, DB 표시만으로 외부 작업 생성 0, 로그인 화면 미리보기 0.
- 표본 수: 서로 다른 구조의 작은 고정 합성 사례를 먼저 정의하고 실제 모델을 연결한다. 실제 채용 사이트 읽기 조회는 별도 표시한다. 이 실험으로 전 사이트 정확도를 추정하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 기존 Device0 모델 2개 합계 약 27.6GiB, 새 모델 실행 없음 |
| 소프트웨어 | 기존 desktop Playwright, 중앙 API, AI 서비스 |
| 모델·체크포인트 | 기존 C1-complex-v4-e1 / 구성된 modelRef를 실행 영수증에 기록 |
| 데이터 버전·해시 | 실행 전에 고정한 합성 관찰과 스크립트 해시를 로컬 결과에 기록 |
| 시드 | 214, temperature 0 |

## 5. 실행 절차

API 권한·기기 lease 시험, DOM 기반 PC 수집 시험, 기존 LG 회귀, 웹 공통 진입점·저장 재표시·로컬 미리보기를 각각 실행한다. 이후 기존 실제 모델 서버로 같은 고정 입력을 평가한다. 신규 설치본과 develop 연결은 배포 영수증을 따로 기록한다.

실행 위치는 `apps/desktop`, `apps/web`, `services/api`, `services/ai`이다. 기존 지원서 쓰기는 하지 않았다.

```text
desktop: node --test tests/generic-question.test.mjs tests/automation-preview.test.mjs tests/automation-preview-browser.test.mjs tests/agent-client.test.mjs tests/pc-agent.test.mjs web-preview/automation-ipc.test.mjs web-preview/automation-bundle.test.mjs web-preview/build-options.test.mjs
web: node --test tests/personal/form-check-browser.test.mjs tests/personal/generic-question-results-browser.test.mjs tests/personal/automation-preview-browser.test.mjs
API: GenericQuestionIntegrationTest, QuestionGatewayTest, QuestionSuggestionInputTest 및 기존 문항/cache 회귀
AI: tests/ai/test_question_suggestion.py, 기존 action suggestion 회귀
실제 모델: 로컬 결과 폴더의 build-model-probe.py → remote-model-probe.py → model-probe-v6.json
실제 PC 실행기: MODEL_TRANSPORT_MODULE=actual-model-transport.mjs node pc-live-model.mjs → live-pc-v3/report.json
실사이트 읽기: node public-read-model.mjs → public-read-v4-dom/site-1.json
```

모델 입력 고정 자료 SHA256은 `753c3caea8d2979c362279c005ce405582f8906b8353c7cf00b968926b1cba72`, 최종 AI 소스 SHA256은 `78acabad816ab34a12ef95f22e7ba2f741e6c66b0cf15569b49c7291cc7c4365`이다. 모델 이름은 `C1-complex-v4-e1-35c03a06948fd218`이다. 이 8건을 보면서 프롬프트를 보완했으므로 미학습 평가셋이나 독립 정확도로 부르지 않는다.

## 6. 결과

| 조건 | 실제 결과 | 의미 |
| --- | --- | --- |
| 기존 2a271a47 | PC 문항 요청 LG 전용 | 일반 입력 모델이 있어도 문항 경로에는 연결되지 않았음 |
| 최초 모델 호출 v1 | 8건 모두 스키마 오류 | 지원하지 않는 uniqueItems 제거, 중복 검사는 애플리케이션에서 유지 |
| 개발 probe v2 | ref 집합 일치5/8, TP7·FP5·FN0 | 이름·로그인 필드 오선택 |
| 개발 probe v5 | ref 집합 일치7/8, TP7·FP1·FN0, 행동2/2 | 복합 경력 사실 입력을 자소서로 고르는 오탐 잔존 |
| 최종 개발 probe v6 | ref 집합 일치7/8, TP7·FP1·FN0, 행동2/2 | 최종 코드에서도 동일 한계. 8회 측정541~1,606ms |
| 최초 2단계 합성 PC 양식 | 문항1/3, 누락2·추가0, 쓰기0 | 모델이 첫 화면에서 너무 일찍 종료 |
| 최종 2단계 합성 PC 양식 | 원문3/3 일치, 누락0·추가0, 쓰기0, 15,128ms | ARIA 설명·Shadow DOM·다음 단계 통과. 기존 답변 보존, 답변 원문 모델 전송0 |
| 실제 Greenhouse 공개 양식 | 1화면·문항0, 쓰기0, 10,981ms | 기본정보·첨부 위주. 문항 수집 성공 표본으로 세지 않음 |
| 실제 Lever 초기 apply 조회 | 모델5칸 선택, 원문 연결0, 24,127ms | HTML label 연결이 없어 QUESTION_TEXT_UNREADABLE. 읽기 재관찰1회 |
| 실제 Lever 공통 DOM 연결 후 | 1화면·원문5개 연결, 쓰기0, 10,986ms | 경험 서술3개 외 학위·언어 사실 질문2개 오선택. 확정 자소서가 아님 |

Lever 읽기 요청24건, 차단한 쓰기 요청3건, 허용한 쓰기0건이다. 로그인·답변 입력·첨부·임시저장·최종제출은 모두0. 사이트별 선택자나 정답 문구를 하드코딩하지 않았다. 입력칸 하나만 있는 작은 부모 구역의 정적 문구를 연결하고 기존 답변·숨김 요소·버튼·스크립트는 제외했다.

CPU 회귀는 API 고유40건, AI 문항23건과 기존 행동54건, desktop 묶음25건 및 마지막 DOM 변경 관련5건을 확인했다. 마지막5건은 묶음과 중복되므로 더해 총30건이라고 보고하지 않는다. 웹3건은 LG 회귀·일반 문항 캐시/분량 단위·로컬 화면 인증/계정 경계를 검사했다. 후속 후보 자동 확정 방지는 실제 Editor와 범용 패널을 실행한 관련9건에서 통과했다. 후보 가져오기→미확인→AI 요청0→사용자 확인 뒤 요청1→재가져오기 미확인 복귀를 확인했다. 기존 LG 공식 문항은 이전 동작을 유지한다.

원본 결과 위치: 로컬 `test-runs/214-generic-integration-20261104/generic-question-20261106-v1/`. 원문·관찰·인증 정보는 Git에 넣지 않는다. 실제 사이트는 [Lever 공개 지원 화면](https://jobs.lever.co/weloglobal/fca0f031-ee2d-48f2-8aa9-f94709a27866/apply), [Greenhouse 공개 지원 화면](https://job-boards.greenhouse.io/aloyoga/jobs/6132689004?gh_jid=6132689004)이며 로그인 후 비공개 문항 검증과 구분한다.

## 7. 해석

기존 모델을 그대로 연결해도 사이트 전용 코드 없이 문항 후보를 읽는 경로는 동작한다. 그러나 원문을 정확히 읽는 것과 그 입력칸이 자기소개서인지 올바르게 고르는 것은 다른 문제다. 실제 화면에서 사실 질문2개가 섞였으므로 UI는 후보·확인 필요로 표시하고 편집기에 옮겼다는 이유만으로 검수 완료 상태를 만들지 않는다. DB도 회원별 부분 관찰을 보관하며 자동 게시·자동 생성 승인을 주지 않는다.

브라우저 전체 시간에는 진단용 SSH 전달·관찰·다음 화면 처리가 포함된다. 짧은 모델 호출 시간이나 학습 성능과 직접 비교하지 않는다. 표본이 작아 실제 사용자 사이트 정확도나 동시 처리량을 추정하지 않는다.

## 8. 한계·위협 요인

기존 실제 지원서의 입력·업로드·저장은 반복하지 않는다. 합성 양식의 성공은 실사이트 완주나 모든 조건부 문항 확인의 증거가 아니다. 모델이 선택하지 못한 문항은 누락이며 JSON 형식 통과만으로 정답 처리하지 않는다. 실사이트 로그인이 막히면 자동 시도를 반복하지 않는다.

## 9. 결론과 다음 행동

### develop·게시 앱의 1차 실연결

- MR170 → develop `5d721435`, Jenkins137 성공. 기존 DB/키/마이그레이션·모델 설정의 읽기 감사 통과.
- 공개 앱 `0.1.0-preview.263`, 310,554,087bytes, SHA256 `8a95bfde322e76fdeafe0f755ce0a4bce367c60e623112f3390ff9c1a63f287b` 다운로드·대조 후 실제 개발 계정 연결200과 generic-question/로컬 미리보기 기능 식별자 확인.
- 중앙의 실제 공개 공고를 대상으로 일반 작업을 생성했지만 PC의 43자/64자 실행권 계약 차이로 모델 호출0. 이를 성공한 문항 수집으로 계산하지 않는다. 같은 작업의 부분 관찰이 중앙에 남았고 새 앱 연결에서 동일 작업 상태·저장 기록을 읽었다. 상세 원인과 수정은 TS-0079.
- 해당 나인하이어 주소의 별도 읽기 진단에서도 다른 페이지 탐색 후 진행이 멈췄다(2화면·문항0, 쓰기0,16,727ms). '문항 없음'이나 실제 전체 문항 검증으로 처리하지 않는다.
- 기존 지원서 입력·업로드·저장은 반복하지 않았다. 앱263의 계약 수정판 배포·실연결은 후속 결과로 구분한다.

### 계약 수정판의 실제 서비스 왕복

- MR171 → develop `ecf06f12`, Jenkins138 성공. 공개 앱 `0.1.0-preview.264`는 310,583,175bytes, SHA256 `3971ab780bac77046a749617788ae4b967e8d37177150eab6e1dcac09ad822e6`다. 실제 다운로드 파일을 대조하고 같은 보호 프로필로 실행했다.
- 실제 개발 회원 연결200 → 웹 버튼으로 일반 문항 작업 생성200 → 기존 `C1-complex-v4-e1-35c03a06948fd218` 호출 → `generic-question-observation.v1` 중앙 저장 → 앱 종료·새 연결에서 관찰 해시 동일을 확인했다. 모의 API·새 GPU 실행·지원서 입력·첨부·임시저장·최종제출은 없다.
- 실행 중 로컬 IPC가 같은 작업의 JPEG 화면을 반환했다. 결과에 이미지 본문을 남기지 않고 유효 이미지 여부와 길이105,439만 기록했다. 이 값은 data URL 문자열 길이이며 파일 bytes나 실제 해상도가 아니다.
- 실제 나인하이어 결과는 **2화면·문항0·부분 관찰**이다. `NAVIGATION_NO_PROGRESS`, `QUESTION_WRITE_BLOCKED`, `QUESTION_ORIGIN_CHANGED`가 남았다. 서비스 연결 통과일 뿐 문항 수집 성공이나 '문항이 없음'의 증거가 아니다. 양수 문항의 실제 서비스 캐시 재사용 분기는 이 사례로 검증하지 못했다.
- 별도 중앙 후보 읽기에서는 컬리의 주소 전환으로0화면·0문항·모델0회(1,629ms), 토스의 주소 전환/요청 차단으로0화면·0문항·모델2회(19,563ms)였다. 두 경우 모두 쓰기0이며 원인을 숨기거나 성공 표본에서만 정확도를 계산하지 않는다.
- 상태 조회 중 단일401이 다시 관찰됐다. API 오류 종류를 확인해 상태 GET의 만료 UPDATE와 작업 처리 사이 MySQL 잠금 충돌로 좁혔다(TS-0079). 로그인은 유지됐고 결과가 중앙에 남았지만, 이 경합을 고치기 전 안정적인 진행 상태 조회가 완료됐다고 하지 않는다.

로컬 영수증은 `published-question-report-0.1.0-preview.264.json`, `status-diagnostic.json`, `central-candidate-read-v2/`다. `passed`는 서비스 왕복 확인에만 해당하며 전체 문항 수집·자동지원 완주 판정이 아니다.

### 상태 조회 잠금 충돌 회귀

수정 전에 고정한 두 로컬 H2 사례에서 만료 GET의 행 변경 실패1건과 쓰기 잠금 중 읽기의 오류1건을 확인했다. 수정 후에는 상태를 응답에서만 계산하고 완료·실패·취소 결과를 보존한다. 만료 작업의 늦은 취소·재요청·기기 해제, 실제 claim의 만료 정리, 새 입력·중단 복구의 busy 판정도 기한에 맞춘다. 생산 DB DDL과 전역 인증 처리는 변경하지 않았다.

JDK21에서 `mvn.cmd -q -Dtest=PcQuestionIntegrationTest,GenericQuestionIntegrationTest test` 및 `mvn.cmd -q -Dtest=InputJobIntegrationTest test`를 실행했다. 클래스별24/30/50회 모두 실패·오류0이다. 상속된 공통 사례가 있어104개의 서로 다른 시험이라고 합산하지 않는다. 변경 전후 집계는 `status-regression-before.json`, `status-regression-after.json`에 있다. 이 회귀는 실제 MySQL deadlock을 로컬에서 그대로 재현한 것이 아니라, 원인이 된 조회 쓰기와 잠금 대기를 확인한 것이다. 수정판 배포 뒤 실제 서비스 요청에서401 여부를 따로 확인한다.

DB 우선 조회, 일반 모델의 읽기 전용 후보 수집, PC 로컬 화면 확인을 하나의 서비스 묶음으로 제공한다. 추가 학습은 사용자 지시대로 이 연결 뒤에 수행한다. 미확인 상태를 없애거나 모든 기업 지원 가능으로 광고하지 않는다. 실제 develop 배포·게시 앱 확인 결과는 후속 배포 영수증과 작업 일지에 기록한다. Jenkins135는 이전 DB 우선 조회 기능까지이며 이번 일반 문항·화면 확인 기능을 포함하지 않는다.

### 상태 조회 수정판의 실제 게시 앱 확인

- MR174 → develop `50f1eecd1096929d74f05c08d321518588900a5a`, Jenkins140 성공. 공개 앱 `0.1.0-preview.266`, 310,630,737bytes, SHA256 `ac680ab43c83d879ff1b5d22ecd92c0b7d5c76a9c3bd9c04fb1bacdedd3ee7cf`를 실제 다운로드·대조했다.
- 같은 개발 계정·기존 모델·중앙 API로 수집 작업을 만들고 앱 재시작 뒤 동일 관찰 해시를 읽었다. 두 실행 모두 상태 조회401은 없었다. 기존 마이그레이션·키·모델 역할 설정의 읽기 감사도 통과했다.
- 최초 확인은 서비스 왕복은 통과했지만 화면 이미지 표시 기준을 충족하지 못해 전체 passed=false로 남겼다. 원인을 확인하지 않은 채 특정 UI 문제로 단정하지 않았다. 좁은 UI 재검증에서는 실제 웹 버튼을 눌러1280×720 JPEG가 디코드된 것을 확인했다. 이미지 자체는 보고서에 남기지 않았다.
- 두 번째 실행의 `passed=true`는 `service_roundtrip_and_local_preview` 범위다. 나인하이어 결과는 여전히2화면·문항0·부분 관찰이며 `NAVIGATION_NO_PROGRESS`, `QUESTION_WRITE_BLOCKED`, `QUESTION_ORIGIN_CHANGED`가 있다. `extractionComplete=false`를 유지한다. 지원서 입력·업로드·임시저장·최종제출은 없다.
- 원본: `published-question-report-0.1.0-preview.266.json`, `published-question-report-0.1.0-preview.266-ui2.json`, `deploy-check-50f1eecd/audit-1793946033661.json`.

이후 사용자가 원한 화면 기능은 이미지가 아니라 실제 작업 브라우저 직접 수정임을 명확히 했다. 위 이미지 검증을 그 요구의 완료로 쓰지 않는다. 같은 브라우저 제어권 인계는 ADR-0146·EXP-0161에서 이어간다.
