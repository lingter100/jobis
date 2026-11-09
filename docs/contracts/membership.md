# 멤버십·테스트 결제

- 상태: 등급·하루 한도·내 멤버십 조회 구현(341). 결제·환불·관리자는 설계. 결정은 [ADR-0149](../adr/0149-membership-test-payment.md), 요구사항은 WF-MEM-01~04·WF-ADM-12·SC-17·SC-29·SC-33·SC-41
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
  "plans": [
    { "plan": "FREE", "price": 0, "periodDays": null, "dailyLimits": { "DRAFT": 3, "REVISION": 5 } },
    { "plan": "PLUS", "price": 4900, "periodDays": 30, "dailyLimits": { "DRAFT": 30, "REVISION": 50 } }
  ]
}
```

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
  "customerKey": "ANONYMOUS"
}
```

- 서버가 설정의 가격·기간으로 `READY` 주문을 만든다. 웹은 이 값으로 결제위젯을 띄우며 금액을 바꿀 수 없다.
- 결제위젯의 `customerKey`는 회원을 알아볼 수 있는 값을 쓰지 않는다(비회원 결제 `ANONYMOUS`).
- 성공 주소는 `/membership/success`, 실패 주소는 `/membership/fail`이다(웹 정적 페이지).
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
4. 토스 승인 API를 호출한다. 성공하면 한 트랜잭션에서 `READY`인 주문만 `PAID`로 바꾸고(상태 조건부 갱신) 이용 기간을 만든다. 이미 PLUS면 현재 만료 시각부터 이어 붙인다.
5. 토스가 거절하면 주문을 `FAILED`로 바꾸고 `402 PAYMENT_REJECTED`, `details`에 토스 `code`·`message`.
6. 응답을 받지 못하는 등 결과가 불명이면 토스 결제 조회로 상태를 확인해 4·5번으로 처리한다. 조회도 실패하면 주문을 `READY`로 두고 `503 PAYMENT_UNAVAILABLE`. 같은 요청을 다시 보내면 조회부터 다시 확인한다. 자동 재결제는 하지 않는다.

### `POST /membership/orders/{orderId}/fail`

실패 주소가 쿼리로 받은 값을 보낸다. 요청 `{ "code": "PAY_PROCESS_CANCELED", "message": "사용자에 의해 결제가 취소되었습니다." }` → `200 { order }`. `READY` 주문만 `FAILED`로 바꾸고, 이미 끝난 주문은 그대로 돌려준다. 등급은 바뀌지 않는다.

### `GET /membership/orders?page&size`

`200 { items: Order[], page, size, hasNext }`. 본인 주문만 최신순이다. `size` 최대 50. `READY`로 남은 주문은 "결제 대기"로 표시한다.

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

`refundable`은 아래 환불 조건을 지금 만족하는지다.

### `POST /membership/orders/{orderId}/cancel`

요청 `{ "reason": "단순 변심" }`(선택, 최대 200자) → `200 { order, membership }`

환불 조건(모두 만족):

- 주문이 `PAID`
- 승인 후 7일 이내
- 그 주문으로 만든 이용 기간이 적용된 동안 받은 AI 요청 0회
- 그 뒤에 이어서 산 이용 기간이 없음

만족하지 않으면 `409 MEMBERSHIP_REFUND_NOT_ALLOWED`, `details.reason`은 `NOT_PAID`·`WINDOW_EXPIRED`·`AI_USED`·`LATER_PERIOD_EXISTS` 중 하나다. 토스 결제 취소 API(전액)가 성공하면 주문을 `CANCELED`, 이용 기간을 `REFUND`로 회수한다. 이미 `CANCELED`면 기존 결과를 `200`으로 준다. 토스 결과가 불명이면 조회로 확인하고, 실패하면 상태를 바꾸지 않고 `503 PAYMENT_UNAVAILABLE`.

## 자소서 AI 한도 적용

`POST /cover-letter-ai/suggestions`([자소서 AI 계약](cover-letter-ai.md))에서 중앙 API가 AI 서비스를 호출하기 전에 검사한다.

1. 오늘(KST) `ai_usage` 행을 `request_count < 한도`일 때만 1 올린다(UPDATE 한 문장). 0행이면 한도 초과이며 AI 서비스를 호출하지 않는다.
2. 이어서 기존 회원별 1분 5건·동시 1건 제한을 확인한다. 여기서 거절되면 1번에서 올린 횟수를 되돌린다.
3. AI 서비스 호출이 실패하면(오류·시간 초과·취소) 올린 횟수를 되돌린다. 결과를 받은 요청만 사용량으로 남는다.
4. 결과를 받았고 PLUS 기간 중이면 그 기간의 `ai_request_count`도 1 올린다(환불 판단용).

한도 초과는 `429 AI_DAILY_LIMIT_EXCEEDED`, `details`에 `taskType`·`limit`·`plan`·`resetsAt`. 기존 화면이 서버 문구를 그대로 보여 주므로 `message`에 한도와 초기화 안내를 담고, 실패가 아니라 오류 ID(`requestId`)는 주지 않는다.

구현은 `CoverLetterAiService`를 바꾸지 않고 `membership.CoverLetterAiDailyLimit`가 빈을 감싸 `generate` 앞뒤에서 검사한다. `jobis.membership.ai-daily-limit-enabled=false`면 감싸지 않는다.

## 관리자 API

관리자 세션과 CSRF를 사용한다. 개인 이력·자소서 본문과 AI 요청 본문은 주지 않는다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/members/{memberId}/membership` | `{ plan, plusEndsAt, periods[], orders[] }`. 기간은 경로·시작·만료·AI 요청 수·회수 정보, 주문은 사용자 결제 내역과 같은 형식. 회원 상세 화면에서 함께 부르며 개인정보 조회 기록은 회원 상세 조회로 남는다 |
| `POST /admin/members/{memberId}/membership/grants` | 요청 `{ "days": 30, "reason": "이벤트 당첨" }`, `days` 1~365, 사유 필수. `201 period`. 결제와 같이 현재 만료 뒤에 이어 붙인다. 탈퇴 회원·관리자 계정은 `400 MEMBERSHIP_GRANT_NOT_ALLOWED`. 감사 로그 `MEMBERSHIP_GRANT` |
| `POST /admin/members/{memberId}/membership/grants/{periodId}/revoke` | 요청 `{ "reason": "..." }`. 관리자 부여 기간만 `ADMIN_REVOKE`로 회수, `200 period`. 결제한 기간은 `409 MEMBERSHIP_PAYMENT_PERIOD`(환불로만 회수), 이미 회수됨은 `409 MEMBERSHIP_PERIOD_REVOKED`. 감사 로그 `MEMBERSHIP_REVOKE` |
| `GET /admin/ai-usage?from&to&query&taskType&page&size` | 날짜(KST) 범위 최대 31일, `query`는 닉네임·이메일 부분 일치. `{ items: [{ memberId, maskedEmail, nickname, usageDate, taskType, requestCount }], page, size, hasNext }`. 이메일은 가린 값만 준다 |

## 설정

한도 설정은 341에서 `.env.example`·`application.yml`에 추가했다. 결제 설정은 342에서 추가한다.

| 이름 | 위치 | 내용 |
| --- | --- | --- |
| `MEMBERSHIP_AI_DAILY_LIMIT_ENABLED` | API | 자소서 AI 하루 한도 적용 여부. 운영 기본값 true, 공용 테스트 설정은 false(멤버십 테스트에서만 켬) |
| `TOSS_PAYMENTS_SECRET_KEY` (342) | API 서버만 | 테스트 시크릿 키(`test_`로 시작). 다른 접두어면 시작을 거부한다 |
| `NEXT_PUBLIC_TOSS_PAYMENTS_CLIENT_KEY` (342) | 웹 | 테스트 클라이언트 키 |
| `MEMBERSHIP_PLUS_PRICE`, `MEMBERSHIP_PLUS_PERIOD_DAYS` (342) | API | 4900, 30 |
| `MEMBERSHIP_DAILY_LIMIT_{FREE,PLUS}_{DRAFT,REVISION}` | API | 3·5, 30·50 |

## 데이터

`membership_order`·`member_membership`·`ai_usage`([서버 ERD](../database/server-erd.md) ③). 탈퇴 시 주문은 보존, 이용 기간·사용량은 삭제한다. 운영 DB는 master 배포마다 개발 스냅샷으로 교체되어(ADR-0018) 운영에서 만든 주문·기간·사용량은 배포 때 사라진다.
