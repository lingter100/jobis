# 멤버십·테스트 결제

- 상태: 등급·하루 한도·내 멤버십 조회 구현(341), 등급 비교·이용권 테스트 결제·결제 내역 구현(342), 관리자 부여·회수·AI 사용량 조회 구현(343), 회원 직접 환불 구현(344). 결정은 [ADR-0149](../adr/0149-membership-test-payment.md), 요구사항은 WF-MEM-01~04·WF-ADM-12·SC-17·SC-29·SC-33·SC-41
- 관련: S15P31B103-340(에픽), 341(등급·한도), 342(결제), 343(관리자), 344(환불)
- 기본 경로 `/api/v1`. 기존 로그인 세션과 쓰기 요청의 CSRF 헤더를 사용한다. 회원 ID는 요청에서 받지 않고 세션에서 얻는다.
- 오류 본문은 공통 형식 `{ code, message, timestamp, details }`다. JSON 시각은 UTC ISO-8601이다.
- **모든 결제는 토스페이먼츠 테스트 키로만 한다. 실제로 청구되지 않는다.** 결제 화면·결과·내역에는 "테스트 결제이며 실제로 청구되지 않습니다"를 항상 표시한다.

## 등급과 한도

| 등급 | 판단 | 하루 AI 한도 (초기값) | 가격·기간 (초기값) |
| --- | --- | --- | --- |
| FREE | 유효한 PLUS 이용 기간이 없음 | 초안 3, 첨삭 5 | 무료 |
| PLUS | 지금 시각이 회수되지 않은 이용 기간 안 | 초안 30, 첨삭 50 | 4,900원 / 30일 |

- 한도·가격·기간은 서버 설정이다. 아래 응답의 값은 설정에서 읽어 주며 화면은 값을 고정해 두지 않는다.
- 사용량은 한국 시간(KST) 자정에 초기화한다. `resetsAt`은 다음 KST 자정을 UTC로 준다.
- 대상은 자소서 AI 초안(`DRAFT`)·첨삭(`REVISION`)이다. 다른 AI 작업은 이번 범위에서 한도를 걸지 않는다.

## 사용자 API

| 메서드·경로 | 인증 | 동작 | 스토리 |
| --- | --- | --- | --- |
| `GET /membership/plans` | 없음 | 등급별 한도·가격·기간 | 342 |
| `GET /membership` | 회원 | 내 등급·만료·오늘 사용량 | 341 |
| `POST /membership/orders` | 회원 | 이용권 주문 생성 | 342 |
| `POST /membership/orders/{orderId}/confirm` | 회원 | 금액 대조 후 토스 승인, PLUS 부여 | 342 |
| `POST /membership/orders/{orderId}/fail` | 회원 | 결제 실패·취소 기록 | 342 |
| `GET /membership/orders?page&size` | 회원 | 내 결제 내역 | 342 |
| `POST /membership/orders/{orderId}/cancel` | 회원 | 조건 확인 후 환불 | 344 |

### `GET /membership/plans`

```json
{
  "testPayment": true,
  "paymentAvailable": true,
  "plans": [
    { "plan": "FREE", "price": 0, "periodDays": null, "dailyLimits": { "DRAFT": 3, "REVISION": 5 } },
    { "plan": "PLUS", "price": 4900, "periodDays": 30, "dailyLimits": { "DRAFT": 30, "REVISION": 50 } }
  ]
}
```

`paymentAvailable`은 서버에 토스 테스트 키가 설정되어 지금 결제할 수 있는지다. `false`면 화면은 등급 비교만 보여 주고 구매 버튼을 숨긴다.

### `GET /membership`

```json
{
  "plan": "PLUS",
  "plusEndsAt": "2026-12-09T03:00:00Z",
  "currentPeriod": { "id": 12, "source": "PAYMENT", "startsAt": "2026-11-09T03:00:00Z", "endsAt": "2026-12-09T03:00:00Z" },
  "usage": [
    { "taskType": "DRAFT", "used": 2, "limit": 30 },
    { "taskType": "REVISION", "used": 0, "limit": 50 }
  ],
  "resetsAt": "2026-11-09T15:00:00Z"
}
```

FREE면 `plusEndsAt`·`currentPeriod`는 `null`이다. 이어 산 기간이 있으면 `plusEndsAt`은 마지막 기간의 만료 시각이다.

### `POST /membership/orders`

요청 `{ "plan": "PLUS" }` → `201`

```json
{
  "orderId": "3f0c2a8e-6b5d-4c1e-9a7f-1d2e3b4c5a6f",
  "orderName": "Jobis PLUS 30일 이용권",
  "amount": 4900,
  "testPayment": true,
  "customerKey": "ANONYMOUS",
  "clientKey": "test_gck_..."
}
```

- 서버가 설정의 가격·기간으로 `READY` 주문을 만든다. 웹은 이 값으로 결제위젯을 띄우며 금액을 바꿀 수 없다.
- 결제위젯의 `customerKey`는 회원을 알아볼 수 있는 값을 쓰지 않는다(비회원 결제 `ANONYMOUS`).
- `clientKey`는 결제위젯 테스트 클라이언트 키다. 브라우저에 공개되는 값이라 API가 시크릿 키와 한 세트인지 검사한 뒤 응답으로 준다. 웹 빌드에 키를 넣지 않는다.
- 성공 주소는 `/membership/success/`, 실패 주소는 `/membership/fail/`이다(웹 정적 페이지, `trailingSlash` 때문에 끝에 `/`를 붙인 절대 주소).
- 오류: 지원하지 않는 등급 `400 MEMBERSHIP_PLAN_INVALID`, 토스 키 미설정 `503 PAYMENT_NOT_CONFIGURED`.

### `POST /membership/orders/{orderId}/confirm`

성공 주소가 쿼리로 받은 값을 그대로 보낸다. 요청 `{ "paymentKey": "tgen_...", "amount": 4900 }` → `200`

```json
{
  "order": { "orderId": "3f0c...", "status": "PAID", "amount": 4900, "testPayment": true, "approvedAt": "2026-11-09T03:00:01Z" },
  "membership": { "plan": "PLUS", "plusEndsAt": "2026-12-09T03:00:01Z" }
}
```

처리 순서:

1. 주문이 없거나 세션 회원의 주문이 아니면 `404 MEMBERSHIP_ORDER_NOT_FOUND`.
2. 저장 금액과 요청 `amount`가 다르면 토스를 호출하지 않고 `400 PAYMENT_AMOUNT_MISMATCH`. 주문은 `READY`로 둔다.
3. 이미 `PAID`이고 같은 `paymentKey`면 기간을 늘리지 않고 기존 결과를 `200`으로 준다. 다른 `paymentKey`거나 `FAILED`·`CANCELED`면 `409 MEMBERSHIP_ORDER_NOT_READY`.
4. 토스 승인 API(`POST /v1/payments/confirm`)를 호출한다. 같은 주문·`paymentKey`는 같은 `Idempotency-Key`(주문 ID와 paymentKey로 만든 UUID)로 보내 중복 승인을 막는다. 응답의 `orderId`·`paymentKey`·`totalAmount`가 주문과 같고 `status`가 `DONE`일 때만 성공으로 본다. 성공하면 한 트랜잭션에서 `READY`인 주문만 `PAID`로 바꾸고(상태 조건부 갱신) 이용 기간을 만든다. 이미 PLUS면 현재 만료 시각부터 이어 붙인다.
5. 토스가 거절하면 주문을 `FAILED`로 바꾸고 `402 PAYMENT_REJECTED`, `details`에 토스 `code`·`message`.
6. 응답을 받지 못함·5xx·`ALREADY_PROCESSED_PAYMENT`·`IDEMPOTENT_REQUEST_PROCESSING`·키 오류처럼 결과가 불명이면 토스 결제 조회(`GET /v1/payments/{paymentKey}`)로 상태를 확인한다. 결제위젯 시크릿 키로는 orderId 조회를 쓸 수 없다. `DONE`이면 4번, `ABORTED`·`EXPIRED`면 5번으로 처리한다. 조회도 실패하거나 아직 승인 전 상태이거나 조회 결과가 주문과 다르면 주문을 `READY`로 두고 `503 PAYMENT_UNAVAILABLE`. 같은 요청을 다시 보내면 같은 멱등 키로 승인을 다시 요청하고 결과가 불명이면 다시 조회한다. 자동 재결제는 하지 않는다.
7. 승인 확인 중에 실패 주소가 먼저 주문을 `FAILED`로 바꿨더라도 토스가 승인한 결제(`DONE`)는 `PAID`로 고쳐 기간을 준다. 토스에 승인된 결제를 잃지 않기 위해서다.

### `POST /membership/orders/{orderId}/fail`

실패 주소가 쿼리로 받은 값을 보낸다. 요청 `{ "code": "PAY_PROCESS_CANCELED", "message": "사용자에 의해 결제가 취소되었습니다." }` → `200 { order }`. `READY` 주문만 `FAILED`로 바꾸고, 이미 끝난 주문은 그대로 돌려준다. 등급은 바뀌지 않는다.

### `GET /membership/orders?page&size`

`200 { items: Order[], page, size, hasNext }`. 본인 주문만 최신순이다. `page` 기본 0, `size` 기본 20·최대 50(넘으면 `400 INVALID_REQUEST`). `READY`로 남은 주문은 "결제 대기"로 표시한다.

```json
{
  "orderId": "3f0c...",
  "orderName": "Jobis PLUS 30일 이용권",
  "amount": 4900,
  "status": "PAID",
  "testPayment": true,
  "method": "간편결제",
  "createdAt": "2026-11-09T02:59:40Z",
  "approvedAt": "2026-11-09T03:00:01Z",
  "canceledAt": null,
  "refundable": true
}
```

`refundable`은 아래 환불 조건을 지금 만족하는지다. 342에서 판단만 구현했고 환불 요청 API·버튼은 344에서 연결한다.

### `POST /membership/orders/{orderId}/cancel`

요청 `{ "reason": "단순 변심" }`(선택, 최대 200자) → `200 { order, membership }`

환불 조건(모두 만족):

- 주문이 `PAID`
- 승인 후 7일 이내
- 그 주문으로 만든 이용 기간이 적용된 동안 받은 AI 요청 0회
- 그 뒤에 이어서 산 이용 기간이 없음

만족하지 않으면 `409 MEMBERSHIP_REFUND_NOT_ALLOWED`, `details.reason`은 `NOT_PAID`·`WINDOW_EXPIRED`·`AI_USED`·`LATER_PERIOD_EXISTS` 중 하나다. 다른 회원의 주문·없는 주문은 `404 MEMBERSHIP_ORDER_NOT_FOUND`, 사유가 200자를 넘으면 `400 INVALID_REQUEST`.

처리 순서(344):

1. 이미 `CANCELED`면 토스를 부르지 않고 기존 결과를 `200`으로 준다.
2. 한 트랜잭션에서 회원 행·주문 행·이용 기간 행을 잠그고 위 조건을 확인한다. 통과하면 이용 기간을 `REFUND`로 **먼저 회수**하고 커밋한다(“환불 처리 중”: 주문 `PAID` + 기간 `REFUND` 회수). 토스 응답을 기다리는 동안 AI를 쓰지 못하게 하려는 것이며, 토스 호출 중에는 DB 잠금을 쥐지 않는다.
3. 토스 결제 취소(`POST /v1/payments/{paymentKey}/cancel`, 결제위젯 시크릿 키)를 부른다. `cancelAmount` 없이 전액, `cancelReason`은 요청 사유(비면 "회원 요청 환불"), `refundableAmount`는 주문 금액이다. `Idempotency-Key`는 주문 ID와 이번 회수 시각으로 만들어 같은 시도의 재확인은 같은 키, 되돌린 뒤 새 시도는 새 키를 쓴다.
4. 응답이 `CANCELED`면 주문을 `CANCELED`(`canceled_at`은 토스 `cancels[].canceledAt`, `cancel_reason`)로 바꾸고 `200 { order, membership }`.
5. 토스가 거절하면(4xx, 예: `NOT_CANCELABLE_PAYMENT`) 회수를 되돌리고 `409 MEMBERSHIP_REFUND_NOT_ALLOWED`, `details.reason=PAYMENT_NOT_CANCELABLE`, `details.code`·`message`에 토스 값.
6. 결과가 불명이면(응답 없음·5xx·`ALREADY_CANCELED_PAYMENT`·`FORBIDDEN_CONSECUTIVE_REQUEST`) 조회(`GET /v1/payments/{paymentKey}`)로 확인한다. `CANCELED`면 4번, 아직 `DONE`이면 회수를 되돌리고 `503 PAYMENT_UNAVAILABLE`, 조회도 실패하면 “환불 처리 중”으로 두고 `503 PAYMENT_UNAVAILABLE`.
7. “환불 처리 중”인 주문에 다시 요청하면 조건 검사 없이 같은 멱등 키로 3번부터 다시 확인한다. 처리 중인 주문을 자동으로 다시 확인하는 작업은 두지 않는다.

결제 내역 항목의 `refundPending`은 “환불 처리 중”인지다(이때 `refundable`은 `false`이고 등급은 FREE로 계산된다).

## 자소서 AI 한도 적용

`POST /cover-letter-ai/suggestions`([자소서 AI 계약](cover-letter-ai.md))에서 중앙 API가 AI 서비스를 호출하기 전에 검사한다.

1. 오늘(KST) `ai_usage` 행을 `request_count < 한도`일 때만 1 올린다(UPDATE 한 문장). 0행이면 한도 초과이며 AI 서비스를 호출하지 않는다. PLUS 기간 중이면 그 기간(회수되지 않은 행)의 `ai_request_count`도 **이때** 1 올린다(환불 판단용, 344). 그 사이 기간이 환불로 회수돼 올리지 못하면 오늘 횟수를 되돌리고 바뀐 등급(FREE)으로 한 번 더 검사한다.
2. 이어서 기존 회원별 1분 5건·동시 1건 제한을 확인한다. 여기서 거절되면 1번에서 올린 횟수를 되돌린다.
3. AI 호출이 실패하면 `CoverLetterAiException.modelCalled()`로 나눈다([ADR-0157](../adr/0157-ai-usage-count-model-called-failures.md)). 모델을 호출해 응답을 받은 뒤의 실패(`INVALID_OUTPUT`·`LENGTH_TARGET_NOT_MET`·`OUTPUT_TRUNCATED`·`SCHEMA_MISMATCH`·`CONTENT_FILTERED`)는 GMS 토큰을 썼으므로 오늘 횟수와 기간 `ai_request_count`를 그대로 둔다. 모델에 닿지 못했거나 불확실한 실패(키 미설정·연결 실패·시간 초과·요청 제한·요청 거절·내부 오류, 그 밖의 예외)는 둘 다 되돌린다.
4. 기간 수를 시작할 때 세므로 AI 요청이 진행 중인 순간의 환불은 `AI_USED`로 거절된다. 하루 한도를 끈 환경(`MEMBERSHIP_AI_DAILY_LIMIT_ENABLED=false`)에서는 기간 수도 세지 않아 `AI_USED` 조건이 적용되지 않는다(운영 기본값 true).

한도 초과는 `429 AI_DAILY_LIMIT_EXCEEDED`, `details`에 `taskType`·`limit`·`plan`·`resetsAt`. 기존 화면이 서버 문구를 그대로 보여 주므로 `message`에 한도와 초기화 안내를 담고, 실패가 아니라 오류 ID(`requestId`)는 주지 않는다.

구현은 `CoverLetterAiService`를 바꾸지 않고 `membership.CoverLetterAiDailyLimit`가 빈을 감싸 `generate` 앞뒤에서 검사한다. `jobis.membership.ai-daily-limit-enabled=false`면 감싸지 않는다.

## 관리자 API

관리자 세션과 CSRF를 사용한다. 최고 관리자와 운영자가 모두 쓴다(ADR-0090, `/admin/**` 관리자 역할 검사). 개인 이력·자소서 본문과 AI 요청 본문은 주지 않는다. 없는 회원은 `404 MEMBER_NOT_FOUND`다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/members/{memberId}/membership` | `{ plan, plusEndsAt, periods[], orders[] }`. 기간·주문은 각 최근 50건. 기간은 아래 형식, 주문은 사용자 결제 내역과 같은 형식. 회원 상세 화면에서 함께 부르며 개인정보 조회 기록은 회원 상세 조회로 남는다 |
| `POST /admin/members/{memberId}/membership/grants` | 요청 `{ "days": 30, "reason": "이벤트 당첨" }`, `days` 1~365, 사유 필수. `201 period`. 결제와 같이 현재 만료 뒤에 이어 붙인다. 탈퇴 회원·관리자 계정은 `400 MEMBERSHIP_GRANT_NOT_ALLOWED`(정지 회원에는 부여할 수 있다). 사유는 1~500자. 감사 로그 `MEMBERSHIP_GRANT`(사유, 변경 내용 `periodId`·`days`·`startsAt`·`endsAt`) |
| `POST /admin/members/{memberId}/membership/grants/{periodId}/revoke` | 요청 `{ "reason": "..." }`. 관리자 부여 기간만 `ADMIN_REVOKE`로 회수, `200 period`. 결제한 기간은 `409 MEMBERSHIP_PAYMENT_PERIOD`(환불로만 회수), 이미 회수됨은 `409 MEMBERSHIP_PERIOD_REVOKED`, 이미 끝난 기간은 `409 MEMBERSHIP_PERIOD_ENDED`, 그 회원의 기간이 아니면 `404 MEMBERSHIP_PERIOD_NOT_FOUND`. 회수 뒤 아직 시작하지 않은 기간(회수한 부여분 뒤에 이어 붙은 결제분 등)은 지금 적용 중인 기간의 끝(없으면 지금)부터 공백 없이 앞으로 당긴다. 길이는 그대로이고 뒤로 미는 일은 없다. 감사 로그 `MEMBERSHIP_REVOKE`(사유, 변경 내용 `periodId`·회수 전 상태·당긴 기간 수 `pulledForward`) |
| `GET /admin/ai-usage?from&to&query&taskType&page&size` | 날짜(KST, `YYYY-MM-DD`, 끝 날짜 포함) 범위 최대 31일이며 넘거나 거꾸로면 `400 INVALID_REQUEST`. 둘 다 생략하면 오늘까지 최근 7일. `query`는 닉네임·이메일 부분 일치(대소문자 무시), `taskType`은 `DRAFT`·`REVISION`, `size` 기본 20·최대 50. `{ items: [{ memberId, maskedEmail, nickname, usageDate, taskType, requestCount }], from, to, page, size, hasNext }`. 날짜 최신순, 같은 날은 횟수 많은 순. 0회 행은 빼고 이메일은 가린 값만 준다. 회원 목록과 같이 개인정보 조회 기록 `MEMBER_LIST`에 남고 `detail.screen`이 `AI_USAGE`다(조회 기간·조건·결과 회원 ID) |

기간 형식:

```json
{ "id": 12, "source": "ADMIN", "orderId": null, "startsAt": "2026-11-10T03:00:00Z", "endsAt": "2026-12-10T03:00:00Z",
  "aiRequestCount": 0, "revokedAt": null, "revokeReason": null, "state": "ACTIVE" }
```

- `source`는 `PAYMENT`·`ADMIN`, `revokeReason`은 `REFUND`·`ADMIN_REVOKE`다. `state`는 조회 시각 기준 `ACTIVE`(적용 중)·`SCHEDULED`(시작 전)·`ENDED`(끝남)·`REVOKED`(회수됨)다.
- 부여 사유와 수행 관리자는 이 표에 두지 않고 감사 로그에 남는다.

## 설정

한도 설정은 341, 결제 설정은 342에서 `.env.example`·`application.yml`에 추가했다.

| 이름 | 위치 | 내용 |
| --- | --- | --- |
| `MEMBERSHIP_AI_DAILY_LIMIT_ENABLED` | API | 자소서 AI 하루 한도 적용 여부. 운영 기본값 true, 공용 테스트 설정은 false(멤버십 테스트에서만 켬) |
| `TOSS_PAYMENTS_SECRET_KEY` (342) | API 서버만 | 결제위젯 테스트 시크릿 키(`test_gsk_`로 시작). 응답·로그에 남기지 않는다 |
| `TOSS_PAYMENTS_CLIENT_KEY` (342) | API 서버 | 결제위젯 테스트 클라이언트 키(`test_gck_`로 시작). 주문 생성 응답으로 웹에 준다 |
| `MEMBERSHIP_PLUS_PRICE`, `MEMBERSHIP_PLUS_PERIOD_DAYS` (342) | API | 4900, 30 |

두 토스 키는 한 세트로 함께 설정한다. 하나만 있거나 운영 키(`live_`)·API 개별 연동 키(`test_ck_`·`test_sk_`)면 API 서버가 시작하지 않는다. 둘 다 비우면 결제만 꺼지고(`paymentAvailable=false`, 주문 생성 `503 PAYMENT_NOT_CONFIGURED`) 나머지 기능은 동작한다.
| `MEMBERSHIP_DAILY_LIMIT_{FREE,PLUS}_{DRAFT,REVISION}` | API | 3·5, 30·50 |

## 데이터

`membership_order`·`member_membership`·`ai_usage`([서버 ERD](../database/server-erd.md) ③). 탈퇴 시 주문은 보존, 이용 기간·사용량은 삭제한다. 운영 DB는 master 배포마다 개발 스냅샷으로 교체되어(ADR-0018) 운영에서 만든 주문·기간·사용량은 배포 때 사라진다.
