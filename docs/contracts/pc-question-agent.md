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

### 저장 문항 재사용 (ADR-0144)

workspace 조회는 외부 수집 없이 기존 관찰과 `questionCache`를 반환한다. 확인 시각과
`previewReusable`, `authenticatedReusable`, `refreshAfter`, `reason`을 표시한다.
저장 원문은 5분 이후에도 유지되지만, 새 확인 요청의 자동 재사용은 같은 회원·대상·조회 범위의
5분 이내 결과에만 적용한다. workspace 변경·부분 수집·미확인 분기에는 적용하지 않는다.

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

임대에는 작업/요청/양식 ID, URL, 수집기 ID, 인증 범위, 소유 회원 ID, 세대·임대 비밀·만료가 포함된다.
기기 자격과 임대 비밀은 서로 다르며 DB에는 해시만 둔다. 결과는 동일 바이트 재전송만 멱등 허용한다.
서버는 본인 양식·현재 revision·원문 버전·요청 만료와 기존 결과 스키마를 한 트랜잭션에서 검사한다.
같은 회원의 PC 동시 처리는 회원→기기→작업 순서로 잠가 요청 교체와 완료의 충돌을 방지한다.

## 수명·실패 처리

- 기기 연결 30일, 회원당 최대 5개. 승인 코드 10분·1회 사용. 코드 발급은 10분당 출처 5회/전체 1,000회 제한.
- 작업 10분, 임대 60초, heartbeat 15초, PC polling 5초. 실행기 중단 후 읽기 재임대는 최대 3세대.
- 온라인 표시는 45초 이내 마지막 응답 기준이다. 오프라인 PC에도 요청할 수 있으나 만료하면 새 요청이 필요하다.
- 취소·기기 폐기·새 요청·임대 세대 변경 뒤 이전 결과는 409로 거절한다. 인증 만료는 401이다.
- 회원 탈퇴는 중앙 기기·미완료 작업을 삭제해 기존 기기 자격을 401로 거절한다. PC 앱은 이 응답을 확인하면 `device`와 모든 `site-*` 보호 저장을 함께 삭제한다. 오프라인 PC는 다음 실행·연결 때 처리한다.
- 로그인 대기는 최대 5분. 로그인/사이트 조회 실패는 답안을 만들어 저장하지 않는다.
- PC 프로세스가 종료되면 실행 작업은 임대 만료 후 재실행할 수 있다. 읽기만 재시도하며 입력·동의·저장은 실행하지 않는다.
- 같은 Windows 사용자 권한을 가진 악성 프로그램까지 OS 암호화가 막는다고 보장하지 않는다.

## 사이트 추가

`services/runner/src/question-adapters.ts`의 수집기 계약에 ID, 고정 출처/로그인 URL,
대상 URL 검사, 인증 판별, 문항 투영, 로그인 필요 판정을 등록한다. 실행 호스트·암호화 저장·중앙 임대는 재사용한다.
현재 중앙 요청/검증은 LG 계약만 승인한다. 새 사이트를 실제 지원하려면 그 사이트의 입력/결과 검증과
중앙 대상 선택도 함께 추가해야 한다. 등록만으로 모든 사이트가 동작하는 것은 아니다.

공식 문항 API가 있으면 읽기 응답을 우선 사용한다. 없으면 DOM/접근성 트리에서 문항·분량·조건과
원문 근거를 추출하는 별도 수집기를 만든다. AI는 이 해석 부분의 후보이며, 로그인/권한/요청 URL/저장
판정을 모델에 맡기거나 모델이 만든 임의 코드를 실행하지 않는다. 이번에는 AI 호출을 추가하지 않았다.
