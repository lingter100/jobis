# PC 문항 실행 계약 v1

173 / [ADR-0062](../adr/0062-pc-question-device-execution.md).
기존 LG 수집 결과 `lg-question-collection.v2`와 회원별 관찰 검증은 유지한다.
로그인 쿠키·저장된 답변·비밀번호는 이 계약의 입력/출력에 포함하지 않는다.

## 사용자 흐름

1. Windows 앱에서 연결 코드를 발급한다. 웹 `/pc-connect/`에서 본인 Jobis 계정으로 로그인하고 코드를 승인한다.
2. 웹의 공고/직무 문항 화면에서 연결할 PC와 문항 확인을 선택한다.
3. PC가 작업을 수신한다. 화면 없는 브라우저로 읽으며, 인증이 필요한 경우에만 전용 채용 사이트 로그인 화면을 연다.
4. 사용자가 로그인하면 같은 작업을 자동 재개한다. 문항 메타데이터를 중앙에 저장하고 웹에서 조회한다.
5. 인증 뒤 로그인 창을 닫고 화면 없는 수집으로 복귀한다. 완료하면 브라우저도 종료한다.
6. 앱 재시작 시 Windows로 보호한 상태를 복구한다. 상태 창은 트레이로 숨길 수 있다. 웹/앱의 연결 해제는 기기를 폐기하며 앱이 확인하면 로컬 로그인 상태도 지운다.

Jobis 웹 로그인과 채용 사이트 로그인은 별개다. 기존 Chrome 로그인 세션을 가져오지 않는다.
앱은 일반 웹의 쿠키를 요구하지 않으며 브라우저 디버깅 포트를 외부에 열지 않는다.

## 웹 API

기존 회원 세션·CSRF가 필요하며 모두 `Cache-Control: no-store`다.

| 경로 (`/api/v1` 아래) | 방식 | 내용 |
| --- | --- | --- |
| `/pc-question-devices` | GET | 본인의 활성 기기·온라인 여부 |
| `/pc-question-devices/approve` | POST | `{connectionCode}` 명시 승인 |
| `/pc-question-devices/{deviceId}/revoke` | POST | 기기 폐기·미완료 작업 취소 |
| `/application-form-workspaces/{id}/pc-jobs` | POST | `{deviceId?, includeAuthenticated, forceRefresh?}` DB 우선 문항 확인 |
| `/application-form-workspaces/{id}/pc-jobs/latest` | GET | 새로고침 뒤 마지막 작업 복구, 없으면 `{}` |
| `/application-form-workspaces/{id}/pc-jobs/{jobId}` | GET | 상태·만료·오류 코드 |
| `/application-form-workspaces/{id}/pc-jobs/{jobId}/cancel` | POST | 미완료 작업 취소 |

작업 상태는 `queued/running/waiting_auth/succeeded/failed/cancelled/expired`다.
`succeeded`는 관찰 저장 성공이며 전체 문항·개인 조건 확인 완료를 뜻하지 않는다.
결과 내부의 `needs_auth/unavailable/empty_unverified`와 범위 미확인은 그대로 표시한다.

### 연결 해제 시 함께 끝나는 작업 (S15P31B103-433)

웹·앱의 연결 해제는 기기를 폐기하면서 그 기기의 끝나지 않은 작업을 같은 트랜잭션에서 끝낸다.
해제한 기기는 다시 연결해도 새 기기가 되므로 이 작업들은 이어지지 않는다. 이미 끝난 작업은 바꾸지 않는다.

| 작업 | 해제 전 상태 | 해제 후 |
| --- | --- | --- |
| 문항 확인(`pc_question_job`) | `queued/running/waiting_auth` | `cancelled`, `PC_DEVICE_REVOKED` |
| 자동 입력 | `queued/observing/waiting_auth/awaiting_approval` | `expired`, `PC_DEVICE_REVOKED` |
| 자동 입력 | `input_queued/applying`(쓰는 중) | `needs_review`, `PC_DEVICE_REVOKED` |
| 입력 승인·범용 입력 승인 | `active` | `revoked` |
| 임시 저장 초안 | `awaiting_approval/approved` | `revoked` |
| 임시 저장 초안 | `consumed`(실행권 발급 뒤) | `needs_review` |
| 읽기 전용 재조회(초안·범용 입력) | `queued/running` | `cancelled` |

자동 입력의 `cancelled`는 사용자가 지원을 닫아 목록에서 내린 상태라 쓰지 않는다.
해제된 기기의 요청은 작업과 관계없이 `401 PC_DEVICE_REVOKED_OR_EXPIRED`다.

### 저장 문항 재사용 (ADR-0144)

workspace 조회는 외부 수집 없이 기존 관찰과 `questionCache`를 반환한다. 확인 시각과
`previewReusable`, `authenticatedReusable`, `refreshAfter`, `reason`을 표시한다.
저장 원문은 5분 이후에도 유지되지만, 새 확인 요청의 자동 재사용은 같은 회원·대상·조회 범위의
5분 이내 결과에만 적용한다. workspace 변경에는 적용하지 않는다. LG의 일부 분야 실패는 재수집 대상이다.
범용 결과는 문항이 있는 부분 관찰 자체를 재표시할 수 있지만 `SAVED_PARTIAL_QUESTIONS`로 구분하고
전체 조건·단계 확인으로 승격하지 않는다.

POST가 최근 결과를 재사용하면 `{state:"cached", applicationId, questionCache}`를 반환하며
작업 ID·revision·관찰을 새로 만들지 않는다. 이 경우 PC 연결이 없어도 되고, 웹은 workspace를
다시 읽는다. `cached`는 실제 작업 상태가 아니다. 수집이 필요한데 PC가 없으면
`400 PC_DEVICE_REQUIRED`다. 같은 활성 요청은 기존 작업을 반환하고 다른 실행 범위의 충돌은
`409 PC_QUESTION_ALREADY_RUNNING`이다. `forceRefresh:true`는 명시적 새 확인이며 기존 원문은
지우지 않는다. 생략하면 false로 처리해 이전 앱 요청과 호환한다.

개인 조건·이후 단계·실제 입력 승인은 이 재사용 판정으로 확인되지 않는다. 채용 사이트 세션은
PC 보호 저장소에만 보관하며 문항 결과에 포함하지 않는다.

## PC 전용 API

`/api/v1/pc-question-agent` 아래 경로다. 웹 세션으로 실행할 수 없다.
`POST /pairings`는 `{label}`을 받아 10분 연결 코드·기기 ID·임의 자격을 최초 한 번 반환한다.
그 외는 `Authorization: Bearer <기기 자격>`이 필요하다. 원문 자격을 로그에 남기지 않는다.

| 기기 경로 `/devices/{deviceId}` 아래 | 방식 | 내용 |
| --- | --- | --- |
| 루트 | GET | 승인 여부·회원 ID·만료, 승인 후 온라인 갱신 |
| `/claim` | POST | 실행할 작업 한 개, 없으면 `{job:{}}` |
| `/revoke` | POST | 본인 기기 폐기 |
| `/jobs/{jobId}/events` | POST | `generation, leaseToken, sequence, state, errorCode` |
| `/jobs/{jobId}/result` | POST | 기존 v2 결과 JSON, `X-Job-Generation`·`X-Job-Lease` |
| `/jobs/{jobId}/question-suggestions` | POST | 범용 읽기 전용 DOM 판단, `generation/leaseToken/pageOrigin/observation` |

임대에는 작업/요청/양식 ID, URL, 수집기 ID, 인증 범위, 소유 회원 ID, 세대·임대 비밀·만료가 포함된다.
기기 자격과 임대 비밀은 서로 다르며 DB에는 해시만 둔다. 결과는 동일 바이트 재전송만 멱등 허용한다.
서버는 본인 양식·현재 revision·원문 버전·요청 만료와 기존 결과 스키마를 한 트랜잭션에서 검사한다.
같은 회원의 PC 동시 처리는 회원→기기→작업 순서로 잠가 요청 교체와 완료의 충돌을 방지한다.

## 수명·실패 처리

- 기기 연결 30일, 회원당 최대 5개. 승인 코드 10분·1회 사용. 코드 발급은 10분당 출처 5회/전체 1,000회 제한.
- 작업 10분, 임대 60초, heartbeat 15초, PC polling 5초. 실행기 중단 후 읽기 재임대는 최대 3세대.
- 상태 GET은 작업·기기 행을 갱신하지 않는다. 만료 시각을 지난 미완료 작업은 응답에서 `expired/PC_JOB_EXPIRED`로 표시하고, DB의 만료 행 정리는 기존 작업 획득 트랜잭션에서 처리한다. 아직 DB 상태가 running이어도 이미 만료된 문항 작업은 새 입력 작업을 막지 않는다. 만료된 실행권으로 이벤트·결과를 제출할 수는 없다.
- 온라인 표시는 45초 이내 마지막 응답 기준이다. 오프라인 PC에도 요청할 수 있으나 만료하면 새 요청이 필요하다.
- 취소·기기 폐기·새 요청·임대 세대 변경 뒤 이전 결과는 409로 거절한다. 인증 만료는 401이다.
- 회원 탈퇴는 중앙 기기·미완료 작업을 삭제해 기존 기기 자격을 401로 거절한다. PC 앱은 이 응답을 확인하면 `device`와 모든 `site-*` 보호 저장을 함께 삭제한다. 오프라인 PC는 다음 실행·연결 때 처리한다.
- 로그인 대기는 최대 5분. 로그인/사이트 조회 실패는 답안을 만들어 저장하지 않는다.
- PC 프로세스가 종료되면 실행 작업은 임대 만료 후 재실행할 수 있다. 읽기만 재시도하며 입력·동의·저장은 실행하지 않는다.
- 같은 Windows 사용자 권한을 가진 악성 프로그램까지 OS 암호화가 막는다고 보장하지 않는다.

## 범용 PC 문항 모드 (ADR-0145)

LG는 `lg-careers.v1` 공식 조회를 유지한다. 그 외 공개 HTTPS 지원 대상은 `generic-question.v1`로
기존 PC DOM 관찰과 구성된 4B 모델을 사용한다. `/claim`의 `X-Jobis-Capabilities`에 이 식별자가
없는 구버전 앱에는 범용 작업을 주지 않는다. 기존 서버 runner 조작 API의 LG 제한은 그대로다.

모델 입력은 `generic-question-model-observation.v1`의 `history/elements`다. 값·체크 상태·선택값·
암호·쿠키·자료 파일은 포함하지 않는다. 응답은 `{suggestion:{question_refs,next_action},modelRef}`다.
`next_action`은 `click|done|needs_user_input`과 현재 `element_ref`뿐이며 임의 코드나 질문 원문을 생성하지 않는다.
중앙은 기기·소유자·세대·실행권·출처를 호출 전후에 확인한다. 문항 판단은 기존 GPU 행동 모델과 같은 슬롯을 사용한다.

결과는 다음 필드만 허용한다.

```text
contractVersion: generic-question-collection.v1
requestId, applicationUrl, observedAt, durationMs
coverage: observed_pages_only
pages[]: pageUrl, pageHash, questions[]
  questions[]: fieldRef, text, maxLength, lengthUnit, required
unreadReasons[], modelRef
```

`text`는 PC가 DOM에서 다시 읽은 원문이다. `lengthUnit`은 `UTF16|UTF8_BYTE|UNSUPPORTED_WORD|null`,
`required`는 `true|false|null`이다. 명시되지 않은 필수 여부는 `null`이며 바이트 제한을 글자 수로 바꾸지 않는다.
`CODE_POINT` 등 현재 투영 계약 밖의 단위는 알 수 없는 값과 사유로 남긴다. 빈 질문 배열은 '문항 없음'의 확정이 아니다.

중앙은 `generic-question-observation.v1`로 기존 회원·공고·직무 관찰에 저장한다.
`coverageVerified/reviewApproved/noQuestionsConfirmed`는 false다. 개인 조건을 본 결과를 다른 회원에게 공유하지 않는다.
명시적 새 조회가 실패하면 이전 원문은 관찰 이력에 보존하지만 현재 결과는 새로운 부분 관찰일 수 있다.

최초 페이지부터 읽기 요청 정책을 적용하며, 입력·업로드·동의·임시저장·최종 제출을 실행하지 않는다.
페이지가 모델 판단 중 바뀌면 클릭 전에 이전 판단을 버리고 최대 두 번만 재관찰한다. 무한 재시도나
쓰기 재전송은 없다. 지원서 생성이나 동의가 필요한 다음 단계는 자동 확인 완료로 표시하지 않는다.

## 실제 작업 브라우저 직접 수정

웹은 작업 상태를 조회한다. `local-browser-control.v1`을 포함한 Windows PC 앱은 일반 문항·범용 입력의
실제 작업 창을 인계한다. `직접 수정하기` 요청 후 실행 중인 동작이 끝나면 같은 창이 열리며 AI는 기다린다.
Jobis 앱으로 돌아와 `AI 작업 이어가기`를 누르면 현재 화면을 다시 읽는다. 이전 모델 참조를 실행하거나
완료한 입력·첨부를 반복하지 않는다. 이미지 버튼은 기본 화면에서 제거했다.

로컬 IPC는 `interactionStatus()`, `takeControl({jobId,controlId,revision})`,
`returnControl({jobId,controlId,revision})`이다. 같은 앱 최상위 허용 경로·로그인·소유 작업만 받으며
임의 URL·코드·쿠키·입력값은 인자로 받지 않는다. `ai_running → pause_requested → user_control → resuming`을
거치며 충돌·기한 만료·계정 변경은 `needs_review/closed`로 표시한다. 사용자 모드도 문항 읽기 전용과
최종 제출 금지 경계를 넓히지 않는다. 서버 저장·새 이력 승인을 수동 편집으로 대신하지 않는다.

기존 `previewStatus/previewCapture`는 진단용으로 남고 서버 이미지 API를 만들지 않는다. LG 전용 기존
문항 경로와 별도 재조회에는 직접 조작을 연결하지 않았으며 현재 작업에서 지원하지 않는다고 안내한다.

등록된 어댑터는 공식 API처럼 검증된 사이트별 최적화가 필요한 경우에만 추가한다.
범용 경로는 사이트마다 전용 스크립트를 요구하지 않지만 모든 채용 사이트 완주를 보장하지 않는다.
