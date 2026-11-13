# 비즈니스 API 계약

기준 주소는 `/api/v1`이다. 현재 구현된 계약은 자체 회원가입·로그인, Google OIDC 로그인·연결, 계정 조회·수정·이메일 인증·비밀번호 변경·탈퇴, 관리자 인증·계정, 공지사항, FAQ, 문의와 커뮤니티다. JSON 시각이 추가되는 경우 UTC ISO-8601을 사용한다.

## 공통 인증

- 개인정보 컬럼 암호화([ADR-0163](../adr/0163-pii-column-encryption.md), 2026-11-12): 회원 이름·휴대폰 번호(`realName`·`phoneNumber`), 관리자 실명·업무 연락처(`realName`·`workPhone`), 문의 답변 이메일(`replyEmail`), 지원용 이력(`/application-profile`의 `rows`)은 DB에 암호문으로 저장한다. API는 지금처럼 원래 값을 주고받으며 요청·응답 형식은 바뀌지 않는다.
- 브라우저는 모든 요청에 `credentials: include`를 사용한다.
- API는 로그인 성공 시 `JOBIS_SESSION` HttpOnly 쿠키를 발급한다. 쿠키 이름은 환경 변수로 바꿀 수 있다.
- `POST`, `PUT`, `PATCH`, `DELETE` 요청 전에 `GET /auth/csrf`를 호출하고 응답의 `headerName`에 `token` 값을 넣는다.
- 인증 오류는 `{ "code": "...", "message": "..." }` JSON으로 반환한다.

## 인증 API

### `GET /auth/csrf`

인증 없이 호출한다.

```json
{
  "token": "csrf-token",
  "headerName": "X-XSRF-TOKEN"
}
```

### `POST /auth/signup/email-verification/request`

세션 없이 호출할 수 있지만 CSRF 토큰은 필요하다. 가입할 이메일로 일회 인증 링크를 보낸다.
이미 가입한 이메일이어도 응답은 같고, 그 주소에는 인증 링크 대신 "이미 가입된 계정이 있다"는 안내 메일을
보낸다. 누구나 부를 수 있는 요청이라 응답으로 가입 여부를 알려 주지 않는다([ADR-0164](../adr/0164-login-failure-response-and-ip-limit.md)).

```json
{
  "email": "user@example.com"
}
```

성공은 `202 Accepted`이며 서버 기준 만료·재발송 가능 시각을 반환한다.

```json
{
  "verificationRequired": true,
  "expiresAt": "2026-11-02T01:30:00Z",
  "resendAvailableAt": "2026-11-02T01:01:00Z"
}
```

가입 전 이메일 인증이 필수가 아닌 설정(`SIGNUP_EMAIL_VERIFICATION_REQUIRED=false`)이면 메일을 보내지 않고
`200 OK`와 `"verificationRequired": false`를 반환한다. 두 시각은 `null`이다. 이메일을 조회하지 않으며
요청 제한에도 넣지 않는다. 화면은 이 응답을 받으면 메일을 기다리지 않고 바로 가입 정보를 받는다.

기본 제한은 같은 이메일 재요청 간격 1분, 이메일당 시간당 5회, IP당 시간당 20회이며 이미 가입한
이메일에도 똑같이 적용한다. 재요청 대기는 `429 SIGNUP_EMAIL_VERIFICATION_COOLDOWN`,
요청 한도 초과는 `429 SIGNUP_EMAIL_VERIFICATION_RATE_LIMITED`, 발송 불가는
`503 EMAIL_DELIVERY_UNAVAILABLE`이다. 이메일 발급 이력은 DB에서 제한하고 IP 제한은 현재 단일 API
프로세스 메모리를 사용하므로 다중 인스턴스 전환 시 공유 제한 저장소로 교체해야 한다.
발송 불가(`503`)로 끝난 요청은 이메일 기준 재요청 간격·시간당 횟수에 넣지 않고 IP 기준 횟수에만 넣는다.

### `POST /auth/signup/email-verification/confirm`

메일 링크의 원문 토큰을 확인해 연결된 정규화 이메일을 반환한다. 이 단계는 메일 보안 스캐너가 회원가입
권한을 소비하지 않도록 토큰을 사용 처리하지 않는다. 최종 소비는 `/auth/signup`에서 회원 생성과 같은
트랜잭션으로 수행한다.

```json
{
  "token": "메일 링크에만 포함된 원문 일회 토큰"
}
```

```json
{
  "email": "user@example.com"
}
```

만료는 `410 SIGNUP_EMAIL_VERIFICATION_TOKEN_EXPIRED`, 잘못된 링크는
`400 INVALID_SIGNUP_EMAIL_VERIFICATION_TOKEN`, 이미 사용·재발급으로 무효화된 링크는
`409 SIGNUP_EMAIL_VERIFICATION_TOKEN_ALREADY_USED`다.

### `POST /auth/signup`

```json
{
  "email": "user@example.com",
  "password": "safe-password1!",
  "nickname": "잡이스사용자",
  "termsAgreed": true,
  "privacyAgreed": true,
  "emailVerificationToken": "메일 링크에만 포함된 원문 일회 토큰",
  "realName": "홍길동",
  "phoneNumber": "010-1234-5678"
}
```

- 이메일: 유효한 형식, 최대 255자. 서버가 공백 제거·소문자 정규화한다.
- 비밀번호: 공백 없이 8~64자, UTF-8 72바이트 이하, 영문·숫자·특수문자 포함.
- 닉네임: 공백 제거 후 2~30자, 중복 불가.
- 이용약관·개인정보 동의는 모두 `true`여야 한다.
- 이름·휴대폰 번호(선택, [ADR-0089](../adr/0089-member-identity-and-find-email.md)): 화면은 필수로 받지만 API는 둘 다 생략할 수 있다. 보내면 둘 다 있어야 한다. 이름은 앞뒤 공백 제거 후 1~50자, 휴대폰 번호는 숫자만 남겨 `01[016789]`로 시작하는 10~11자리다. 인증하지 않으며 아이디 찾기에만 쓴다. 틀리면 `400 INVALID_MEMBER_IDENTITY`.
- 인증 토큰의 이메일과 가입 이메일이 같고 토큰이 만료·사용되지 않았어야 한다. 토큰은 회원 생성과 같은 트랜잭션에서 한 번만 소비한다.
- 성공: `200 OK`, 세션 쿠키와 회원 응답.
- 주요 오류: `EMAIL_VERIFICATION_REQUIRED`, `SIGNUP_EMAIL_VERIFICATION_EMAIL_MISMATCH`,
  `INVALID_SIGNUP_EMAIL_VERIFICATION_TOKEN`, `SIGNUP_EMAIL_VERIFICATION_TOKEN_EXPIRED`,
  `SIGNUP_EMAIL_VERIFICATION_TOKEN_ALREADY_USED`, `EMAIL_ALREADY_EXISTS`,
  `NICKNAME_ALREADY_EXISTS`, `WEAK_PASSWORD`, `INVALID_MEMBER_IDENTITY`, `VALIDATION_ERROR`.

### `POST /auth/login`

```json
{
  "email": "user@example.com",
  "password": "safe-password1!"
}
```

- 성공: `200 OK`, 기존 세션과 별개인 새 세션 쿠키와 회원 응답.
- 없는 이메일, 틀린 비밀번호, 잠긴 계정, 비밀번호가 없는 Google 전용 계정은 모두 같은 `401 INVALID_CREDENTIALS`와 같은 문구("이메일 또는 비밀번호가 올바르지 않습니다. 여러 번 틀리면 15분 동안 로그인이 제한됩니다.")를 반환한다. 가입 여부가 응답으로 드러나지 않게 하기 위해서다([ADR-0164](../adr/0164-login-failure-response-and-ip-limit.md)).
- 연속 실패 5회 이후 15분 동안은 맞는 비밀번호도 같은 `401`로 거절한다. 로그인 응답에서 `423 ACCOUNT_TEMPORARILY_LOCKED`는 쓰지 않는다. 잠긴 사람은 비밀번호 재설정으로 바로 풀 수 있다.
- 한 접속 주소(IP)에서 15분 동안 로그인 실패가 20회 쌓이면 그 주소의 로그인 요청을 `429 LOGIN_RATE_LIMITED`로 거절한다. 성공한 로그인은 세지 않는다. 관리자 로그인과 횟수를 함께 센다. 단일 API 인스턴스의 메모리 제한이다.
- 정지된 일반 회원은 `403 ACCOUNT_SUSPENDED`다. 메시지에 사유·기간·이의 안내가 들어 있어 화면은 메시지를 그대로 보여 주면 된다. `details`에 `reason`과 `suspendedUntil`(영구 정지면 없음)을 준다. 정지 기간이 이미 지났으면 바로 해제하고 로그인시킨다([ADR-0087](../adr/0087-member-sanctions.md)). Google 로그인도 같다.
- 탈퇴 계정과 이용 중지된 관리자 계정은 `403 ACCOUNT_UNAVAILABLE`을 반환한다.
- 관리자 계정은 비밀번호가 맞아도 `403 ADMIN_LOGIN_REQUIRED`다. 관리자는 `POST /admin/auth/login`을 쓴다.

### `POST /auth/google`

Google Identity Services가 브라우저에 전달한 ID 토큰을 API가 검증하고 Jobis 세션을 발급한다.

```json
{
  "credential": "google-id-token",
  "signup": true,
  "nickname": "잡이스사용자",
  "termsAgreed": true,
  "privacyAgreed": true
}
```

- 이미 연결된 Google `sub`이면 `signup`과 가입 필드는 무시하고 기존 회원으로 로그인한다.
- 처음 보는 Google `sub`는 `signup: true`, 2~30자 닉네임, 두 필수 동의가 있어야 회원을 생성한다. 이름·휴대폰 번호(`realName`, `phoneNumber`)는 이메일 가입과 같은 규칙의 선택 값이다. Google 전용 회원에는 비밀번호 자격증명을 만들지 않는다.
- 처음 보는 `sub`로 로그인만 요청하면 `409 GOOGLE_SIGNUP_REQUIRED`다.
- 같은 이메일의 기존 자체 회원이 있으면 자동 병합하지 않고 `409 GOOGLE_ACCOUNT_LINK_REQUIRED`다. 자체 로그인 후 `/auth/google/link`를 사용한다.
- 토큰의 서명·만료·발급자·대상 client ID·`sub`·검증 이메일을 확인하지 못하면 `401 INVALID_GOOGLE_ID_TOKEN`이다.
- 관리자 계정에 연결된 `sub`면 `403 ADMIN_LOGIN_REQUIRED`다.

### `POST /auth/google/link`

유효한 Jobis 세션이 필요하다.

```json
{
  "credential": "google-id-token",
  "password": "current-password"
}
```

현재 비밀번호로 재인증한 회원과 검증된 Google `sub`를 명시적으로 연결한다. 비밀번호가 틀리면 자체 로그인과 같은 실패·잠금 정책을 적용한다. 다른 회원에 연결된 Google 계정은 `409 GOOGLE_IDENTITY_ALREADY_LINKED`, 현재 회원에 이미 다른 Google 계정이 연결되어 있으면 `409 GOOGLE_IDENTITY_REPLACEMENT_NOT_ALLOWED`다. 관리자 계정은 `403 GOOGLE_LINK_NOT_ALLOWED`다.

```json
{
  "googleConnected": true
}
```

### `GET /auth/connections`

유효한 Jobis 세션이 필요하다. 현재 회원의 외부 로그인 연결 상태를 반환한다.

```json
{
  "googleConnected": true
}
```

### `GET /auth/me`

유효한 세션이 필요하다. 성공 응답은 다음과 같다.

```json
{
  "id": 1,
  "email": "user@example.com",
  "nickname": "잡이스사용자",
  "role": "USER",
  "passwordChangeRequired": false,
  "adminLevel": null
}
```

세션이 없거나 만료·폐기되었으면 `401 AUTHENTICATION_REQUIRED`다. `passwordChangeRequired`는 발급한 관리자 계정이 초기 비밀번호를 아직 바꾸지 않았을 때만 `true`다. `adminLevel`은 관리자 계정의 권한 단계(`SUPER` 최고 관리자 | `OPERATOR` 운영자)이고 일반 회원은 `null`이다([ADR-0090](../adr/0090-admin-levels-and-revocation.md)). 가입·로그인 응답도 같은 형식이다.

### `POST /auth/logout`

현재 세션을 폐기하고 세션 쿠키를 즉시 만료시킨다. 성공은 본문 없는 `204 No Content`다.

### `POST /auth/password-reset/request`

세션 없이 호출할 수 있지만 CSRF 토큰은 필요하다. 이메일 형식이 유효하면 존재하지 않는 이메일,
Google 전용 계정, 로컬 비밀번호 계정 모두 동일한 `202 Accepted`와 아래 응답을 반환한다. 로컬
자격증명이 있는 활성 계정에만 내부적으로 메일을 발송한다. 발송 중 실패도 계정 존재를 노출하지 않도록
응답을 바꾸지 않는다.

메일을 보낼 수 없는 설정(발송 꺼짐, SMTP 서버·발신 주소 없음)이면 계정을 조회하기 전에 모든 요청을
`503 EMAIL_DELIVERY_UNAVAILABLE`로 거절한다. 계정과 무관하게 같은 응답이며 요청 제한에 넣지 않는다.

```json
{
  "email": "user@example.com"
}
```

```json
{
  "message": "입력한 이메일로 로그인 가능한 계정이 있으면 비밀번호 재설정 메일을 보냈습니다."
}
```

이메일과 요청 IP를 각각 한 시간 창으로 제한한다. 기본값은 이메일당 5회, IP당 20회이며 초과하면
`429 PASSWORD_RESET_RATE_LIMITED`다. 현재 단일 API 인스턴스의 메모리 제한기이므로 다중 인스턴스로
확장할 때는 공유 저장소 기반 제한으로 교체한다.

### `POST /auth/password-reset/confirm`

메일 링크의 원문 토큰과 새 비밀번호를 보낸다. 세션 없이 호출할 수 있지만 CSRF 토큰은 필요하다.

```json
{
  "token": "메일 링크에만 포함된 원문 일회 토큰",
  "newPassword": "new-password2@"
}
```

- DB에는 토큰의 SHA-256 해시와 발급·만료·사용 시각만 저장한다.
- 새 토큰을 발급하면 같은 회원의 기존 미사용 토큰을 모두 무효화한다.
- 조건부 단일 갱신으로 토큰을 원자적으로 한 번만 사용 처리한다.
- 새 비밀번호는 가입과 같은 정책을 적용하고 현재 비밀번호와 달라야 한다.
- 성공은 `204 No Content`이며 모든 기존 Jobis 세션을 폐기한다.
- 만료는 `410 PASSWORD_RESET_TOKEN_EXPIRED`, 잘못된 링크는
  `400 INVALID_PASSWORD_RESET_TOKEN`, 이미 사용·재발급으로 무효화된 링크는
  `409 PASSWORD_RESET_TOKEN_ALREADY_USED`다.

### `POST /auth/find-email`

아이디(이메일) 찾기([ADR-0089](../adr/0089-member-identity-and-find-email.md)). 세션 없이 호출할 수 있지만 CSRF 토큰은 필요하다.

```json
{
  "realName": "홍길동",
  "phoneNumber": "010-1234-5678"
}
```

```json
{
  "accounts": [
    { "maskedEmail": "us**@example.com", "loginMethods": ["LOCAL"] },
    { "maskedEmail": "ho**@gmail.com", "loginMethods": ["GOOGLE"] }
  ]
}
```

- 이름이 정확히 같고 휴대폰 번호(숫자만 비교)가 같은 일반 회원을 모두 준다. 관리자 계정과 탈퇴 계정은 빼고, 정지 계정은 포함한다.
- 휴대폰 번호를 인증하지 않으므로 이메일은 가린 값만 준다. 아이디 부분 앞 2글자(2글자 이하면 첫 글자) 뒤를 `**`로 바꾸고 도메인은 그대로 둔다.
- 일치하는 계정이 없어도 `200`과 빈 `accounts`다. 이름·번호를 넣지 않고 가입한 회원도 찾을 수 없다.
- 형식 오류는 `400 INVALID_MEMBER_IDENTITY`. IP당 1시간 10회, 같은 이름·번호 조합 1시간 5회를 넘으면 `429 FIND_EMAIL_RATE_LIMITED`다. 단일 API 인스턴스의 메모리 제한이다.
- 이름·휴대폰 번호는 DB에 암호문으로 저장하고 조회는 휴대폰 번호의 검색용 해시로 한다([ADR-0163](../adr/0163-pii-column-encryption.md)). 요청·응답 형식과 요청 제한은 그대로다.

## 내 계정 API

관리자 계정은 이 절의 닉네임 변경(`PATCH /account`), 이름·휴대폰 번호 등록(`PUT /account/identity`), 이메일 인증 요청(`POST /account/email-verification`), 비밀번호 변경(`POST /account/password`), 탈퇴(`POST /account/withdrawal`)를 쓸 수 없고 `403 ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED`다. 관리자는 [관리자 내 계정](#관리자-내-계정)과 `POST /admin/auth/password`를 쓰고, 계정 정리는 최고 관리자의 이용 중지·해지로 한다([ADR-0090](../adr/0090-admin-levels-and-revocation.md)).

### `GET /account`

유효한 Jobis 세션이 필요하다. 이메일·닉네임과 현재 계정에 실제로 존재하는 로그인 수단을 반환한다.

```json
{
  "id": 1,
  "email": "user@example.com",
  "nickname": "잡이스사용자",
  "emailVerified": false,
  "loginMethods": ["LOCAL", "GOOGLE"],
  "realName": "홍길동",
  "phoneNumber": "01012345678"
}
```

- `realName`·`phoneNumber`는 등록하지 않았으면 `null`이다. 번호는 숫자만 준다.
- `LOCAL`은 비밀번호 자격증명이 있을 때, `GOOGLE`은 Google `sub` 연결이 있을 때만 포함한다.
- `emailVerified`는 자체 이메일 인증을 완료했거나 검증된 Google 연결 이메일과 Jobis 로그인 이메일이 같을 때 `true`다.
- Google 연결 이메일이 다르더라도 계정 연결이나 Jobis 로그인 이메일을 자동 변경하지 않는다.

### `PATCH /account`

유효한 세션과 CSRF 토큰이 필요하다. 이번 계약에서 변경할 수 있는 값은 닉네임뿐이다.

```json
{
  "nickname": "새닉네임"
}
```

- 닉네임은 앞뒤 공백을 제거한 2~30자이며 대소문자 구분 없이 중복될 수 없다.
- 성공은 `GET /account`와 같은 최신 계정 응답이다.
- 중복은 `409 NICKNAME_ALREADY_EXISTS`, 길이 오류는 `400 INVALID_NICKNAME`이다.
- 이메일 변경은 이 API의 범위가 아니다.

### `PUT /account/identity`

유효한 세션과 CSRF 토큰이 필요하다. 아이디 찾기용 이름·휴대폰 번호를 등록하거나 바꾼다([ADR-0089](../adr/0089-member-identity-and-find-email.md)).

```json
{
  "realName": "홍길동",
  "phoneNumber": "010-1234-5678"
}
```

- 둘 다 필수다. 형식은 가입과 같고 틀리면 `400 INVALID_MEMBER_IDENTITY`다.
- 성공은 `GET /account`와 같은 최신 계정 응답이다.

### `POST /account/email-verification`

유효한 세션과 CSRF 토큰이 필요하다. 현재 계정 이메일로 소유 확인 메일을 발송하고 `202 Accepted`와 아래 시각을 반환한다. 웹은 서버가 계산한 `resendAvailableAt`을 기준으로 재발송 남은 시간을 표시한다. 응답에 원문 토큰을 포함하지 않는다.

```json
{
  "expiresAt": "2026-10-29T10:30:00Z",
  "resendAvailableAt": "2026-10-29T10:01:00Z"
}
```

- 링크 기본 만료는 30분이며 한 번만 사용할 수 있다.
- 회원별 재요청 간격은 1분, 시간당 최대 5회다.
- 이미 인증한 이메일은 `409 EMAIL_ALREADY_VERIFIED`다.
- SMTP가 비활성화됐거나 발송에 실패하면 `503 EMAIL_DELIVERY_UNAVAILABLE`다.

### `POST /account/email-verification/confirm`

세션 없이 호출할 수 있지만 CSRF 토큰은 필요하다. 메일 링크 화면이 아래 요청을 보내며 성공은 `204 No Content`다. 보안 메일 스캐너가 링크 조회만으로 토큰을 소비하지 않도록 사용자가 화면의 확인 버튼을 눌러야 한다.

```json
{
  "token": "메일 링크에만 포함된 원문 일회 토큰"
}
```

토큰 원문은 저장하지 않고 SHA-256 해시로 조회한다. 링크 화면은 결과에 맞는 안내와 내 계정 이동 경로를 제공한다.

- 조회할 수 없는 변조·잘못된 토큰은 `400 INVALID_EMAIL_VERIFICATION_TOKEN`이다.
- 만료된 토큰은 `410 EMAIL_VERIFICATION_TOKEN_EXPIRED`다.
- 이미 사용했거나 재발송으로 무효화된 토큰은 `409 EMAIL_VERIFICATION_TOKEN_ALREADY_USED`다.
- 회원이 탈퇴했거나 이메일 스냅샷과 현재 이메일이 다른 경우는 `400 INVALID_EMAIL_VERIFICATION_TOKEN`이다.

### `POST /account/password`

자체 비밀번호 계정 전용이다. 유효한 세션과 CSRF 토큰이 필요하다.

```json
{
  "currentPassword": "현재 비밀번호",
  "newPassword": "새 비밀번호"
}
```

- 현재 비밀번호를 기존 로그인 잠금 정책으로 재확인한다.
- 새 비밀번호는 가입과 같은 정책을 적용하고 현재 비밀번호와 달라야 한다.
- 성공은 `204 No Content`이며 현재 브라우저를 포함한 모든 Jobis 세션을 폐기하고 세션 쿠키를 만료시킨다.
- 비밀번호 자격증명이 없는 계정은 `400 PASSWORD_CHANGE_UNAVAILABLE`다. Google 전용 계정의 비밀번호 추가는 별도 범위다.

### `POST /account/withdrawal`

유효한 세션과 CSRF 토큰이 필요하다. `confirmation`은 정확히 `회원 탈퇴`여야 한다.

자체 비밀번호 자격증명이 있는 계정:

```json
{
  "confirmation": "회원 탈퇴",
  "password": "현재 비밀번호"
}
```

Google 전용 계정:

```json
{
  "confirmation": "회원 탈퇴",
  "googleCredential": "새로 발급받은 Google ID 토큰"
}
```

- 자체 계정은 현재 비밀번호, Google 전용 계정은 현재 회원에 연결된 것과 동일한 Google `sub`를 다시 확인한다.
- 성공은 `204 No Content`이며 모든 인증 수단·세션과 중앙 개인 자료를 삭제하고 계정을 `WITHDRAWN` tombstone으로 비식별화한다.
- 즐겨찾기·알림·좋아요·투표·차단 관계·커뮤니티 글 조회 기록(`community_post_view`)과 경력 구분·관심 직무·관심 기업(`career_interest`, `interest_job_category`, `interest_company`)은 삭제한다. 커뮤니티 글·댓글과 신고 기록은 서비스 안전과 다른 회원의 문맥을 위해 비식별 작성자로 보존한다.
- 암호화 파일은 즉시 삭제를 시도하고 실패 항목은 `account_file_deletion` 대기열에서 재시도한다.
- 중앙 PC 기기·작업을 삭제해 기기 자격을 즉시 무효화한다. PC 앱은 다음 polling 또는 재실행에서 `401`을 받으면 보호 저장소의 기기 자격과 모든 채용 사이트 로그인 상태를 함께 삭제한다. 오프라인 PC의 물리 파일 삭제는 다음 연결 전까지 완료되지 않는다.
- 채용 사이트 세션은 운영 백업에 포함하지 않는다. 기존 DB·파일 백업은 탈퇴 응답에서 수정·즉시 삭제하지 않으며, 최대 보존 기간과 복원 후 탈퇴 삭제 재적용은 아직 미확정이므로 백업 삭제 완료로 표시하지 않는다.

### `GET /account/career-interests`

S15P31B103-324. 이력·관심기업 관리(`/account/career`)의 경력 구분·총 경력·관심 직무·관심 기업이다. 유효한 세션이 필요하고 본인 자료만 반환한다. 응답은 `Cache-Control: private, no-store`다. 학력·최근 직장·직무는 지원용 이력(`/application-profile`)에서 관리하며 이 API에 없다.

```json
{
  "ownerId": "12",
  "revision": 4,
  "careerType": "EXPERIENCED",
  "totalCareerYears": 4,
  "jobCategories": ["IT·인터넷", "연구개발·설계"],
  "companies": ["삼성전자", "네이버"],
  "updatedAt": "2026-11-09T02:00:00Z"
}
```

- 저장한 적이 없으면 `revision: 0`, `careerType`·`totalCareerYears`·`updatedAt`은 `null`, 두 목록은 빈 배열이다.
- `careerType`은 `NEW`(신입)·`EXPERIENCED`(경력)·`BOTH`(경력이지만 신입 지원도 고려) 또는 `null`이다. `totalCareerYears`는 1~20이며 20은 '20년 이상'이다.
- `jobCategories`는 화면의 고정 직무 12개 순서, `companies`는 저장한 순서다.

### `PUT /account/career-interests`

유효한 세션과 CSRF 토큰이 필요하다. 화면 전체를 한 번에 교체 저장한다. 회원 ID는 세션으로 정하고 `expectedOwnerId`는 세션 회원과 같은지만 확인한다.

```json
{
  "expectedOwnerId": "12",
  "revision": 3,
  "careerType": "EXPERIENCED",
  "totalCareerYears": 4,
  "jobCategories": ["IT·인터넷", "연구개발·설계"],
  "companies": ["삼성전자", "네이버"]
}
```

- 성공: `200`과 `GET` 응답과 같은 본문. 저장할 때마다 `revision`이 1 오른다. 값이 그대로면 올리지 않는다.
- 기업명은 앞뒤 공백을 지우고 연속 공백을 하나로 줄여 저장한다. 1~100자, 최대 20개다. 공백·대소문자만 다른 이름은 같은 기업으로 본다.
- 총 경력은 `EXPERIENCED`·`BOTH`일 때만 저장할 수 있고 비워 둘 수 있다.

| 상황 | 응답 |
| --- | --- |
| 비로그인 | `401 AUTHENTICATION_REQUIRED` |
| CSRF 토큰 없음 | `403` |
| 관리자 계정(`GET`·`PUT`) | `403 ADMIN_ACCOUNT_FEATURE_NOT_ALLOWED` ([ADR-0090](../adr/0090-admin-levels-and-revocation.md)) |
| `expectedOwnerId`가 세션 회원과 다름(다른 탭에서 계정 전환) | `409 ACCOUNT_CHANGED` |
| `revision`이 현재 저장본과 다름(다른 창에서 먼저 저장) | `409 CAREER_INTEREST_CONFLICT`. 저장값은 바뀌지 않는다 |
| 목록에 없거나 중복된 직무, 알 수 없는 경력 구분, 연차 범위 밖, 신입·미선택인데 연차 있음, 빈 기업명·100자 초과 | `400 CAREER_INTEREST_INVALID` |
| 관심 기업 중복 | `400 INTEREST_COMPANY_DUPLICATE` |
| 관심 기업 20개 초과 | `400 INTEREST_COMPANY_LIMIT` |
| DB 장애 | `503 CAREER_INTEREST_UNAVAILABLE` |

저장한 정보는 아직 추천·알림에서 쓰지 않는다. 탈퇴하면 삭제한다.

## 관리자 API

[ADR-0072](../adr/0072-admin-account-and-area.md)·[ADR-0090](../adr/0090-admin-levels-and-revocation.md) 기준이다. `/admin/auth/login`을 뺀 `/admin/**`는 관리자 세션이 필요하며 서버가 매 요청 역할을 검사한다. 비로그인은 `401 AUTHENTICATION_REQUIRED`, 일반 회원은 `403 ACCESS_DENIED`다. `/admin/accounts/**`(관리자 계정 관리)는 최고 관리자만 쓰며 운영자도 `403 ACCESS_DENIED`다. 관리 행위는 감사 로그(`admin_audit_log`)에 남고 감사 로그를 고치거나 지우는 API는 없다.

초기 비밀번호를 바꾸기 전(`passwordChangeRequired = true`)에는 `GET /auth/csrf`, `GET /auth/me`, `POST /auth/logout`, `POST /admin/auth/password`만 허용하고 나머지는 `403 PASSWORD_CHANGE_REQUIRED`다.

### `POST /admin/auth/login`

요청·잠금·실패 응답(`401 INVALID_CREDENTIALS`, `429 LOGIN_RATE_LIMITED`)은 `POST /auth/login`과 같고 관리자 계정만 세션을 받는다. 일반 회원 계정은 비밀번호가 맞아도 `403 ADMIN_ACCOUNT_REQUIRED`다. 응답은 회원 응답이며 `passwordChangeRequired`로 비밀번호 변경 화면 이동 여부를 판단한다.

### `POST /admin/auth/password`

```json
{
  "currentPassword": "initial-password1!",
  "newPassword": "changed-password2@"
}
```

- 성공: 본문 없는 `204 No Content`. 변경 필요 표시가 풀리고 현재 세션을 그대로 쓴다. 같은 계정의 다른 활성 세션은 모두 폐기하며 다음 요청부터 `401`이다. 첫 로그인 강제 변경에도 같다(2026-11-06 S15P31B103-323).
- 현재 비밀번호 오류는 `401 INVALID_CREDENTIALS`이며 로그인과 같은 실패 횟수·잠금을 적용한다. 잠긴 동안에는 `423 ACCOUNT_TEMPORARILY_LOCKED`다. 이미 로그인한 본인의 요청이라 로그인과 달리 잠금 사실을 알려 준다(Google 연결·탈퇴의 비밀번호 재확인도 같다).
- 새 비밀번호가 규칙에 맞지 않으면 `400 WEAK_PASSWORD`, 현재와 같으면 `400 PASSWORD_REUSED`다.
- 첫 로그인 강제 변경과 관리자 내 계정의 평소 변경이 같은 API를 쓴다.

### 관리자 내 계정

SC-38. 최고 관리자·운영자 모두 쓴다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/me` | 내 정보 `{ id, email, nickname, level, realName, department, workPhone, createdAt }` |
| `PUT /admin/me` | `{ "realName": "...", "department": "...", "workPhone": "..." }`. 소속·직무(1~100자)는 필수, 업무 연락처는 선택이며 비우면 지운다. 실명은 비어 있는 계정만 한 번 입력할 수 있고 생략하면 그대로 둔다. 이미 있는 실명과 다른 값이면 `400 REAL_NAME_CHANGE_NOT_ALLOWED`(최고 관리자가 고친다). 응답은 `GET /admin/me`와 같다 |
| `GET /admin/me/logins` | 최근 로그인 10건, 최신순. `[{ "loggedInAt": "...", "browser": "User-Agent 원문 또는 null", "status": "ACTIVE" }]`. `status`는 `ACTIVE`(사용 중) \| `LOGGED_OUT`(로그아웃·폐기) \| `EXPIRED`(만료). 세션은 지우지 않고 폐기 시각만 남기므로 세션 기록을 그대로 쓴다. IP는 저장하지 않는다 |

- 프로필이 바뀌면 감사 로그 `ADMIN_PROFILE_UPDATE`(실명·소속의 변경 전후, 업무 연락처는 바뀐 여부만)를 남긴다. 바뀐 것이 없으면 남기지 않는다.

### `GET /admin/accounts`

관리자 계정 목록을 ID 오름차순으로 반환한다. 비밀번호·세션 정보는 없다.

```json
[
  {
    "id": 1,
    "email": "jobis_admin@jobis.ssafy",
    "nickname": "jobis_admin",
    "status": "ACTIVE",
    "level": "SUPER",
    "realName": null,
    "department": null,
    "workPhone": null,
    "createdAt": "2026-10-27T05:00:00Z",
    "revokedAt": null
  }
]
```

- `status`는 `ACTIVE`(이용 중) | `SUSPENDED`(이용 중지) | `REVOKED`(해지)다.
- `level`은 `SUPER`(최고 관리자) | `OPERATOR`(운영자)다. 표 도입 전 관리자는 `realName`·`department`가 `null`일 수 있다.

### `POST /admin/accounts`

```json
{
  "email": "staff@example.com",
  "name": "운영 담당",
  "realName": "홍길동",
  "department": "운영팀 매니저",
  "workPhone": "02-1234-5678"
}
```

- 성공: `201 Created`. 서버가 비밀번호 규칙에 맞는 16자 초기 비밀번호를 만들어 **이 응답에서 한 번만** 돌려준다. 서버에는 해시만 저장하며 다시 조회할 수 없다.
- 이메일은 소문자로 정규화하며 도메인은 제한하지 않는다. `name`은 앞뒤 공백 제거 후 2~30자이고 화면에 보이는 표시 이름(닉네임)으로 쓴다.
- `realName`(1~50자)·`department`(1~100자)는 필수, `workPhone`은 선택이며 30자 이하의 숫자·`+`·`(`·`)`·`-`·공백만 받는다.
- 새 계정은 운영자(`OPERATOR`)로 발급한다.
- 이미 쓰는 이메일·이름은 `409 EMAIL_ALREADY_EXISTS` · `NICKNAME_ALREADY_EXISTS`다. 일반 회원을 관리자로 승격하는 API는 없다.
- 감사 로그 `ADMIN_ACCOUNT_CREATE`(대상 `MEMBER`, 변경 내용에 이메일·이름·권한·실명·소속. 비밀번호·업무 연락처는 넣지 않음).

```json
{
  "id": 2,
  "email": "staff@example.com",
  "nickname": "운영 담당",
  "initialPassword": "xY7#..."
}
```

### `POST /admin/accounts/{memberId}/suspend`

일시적인 권한 회수(휴직 등)는 이용 중지로 한다. 다시 사용할 수 있다.

```json
{ "reason": "담당 종료" }
```

- 성공: `200 OK`, 계정 목록 항목 형식(`status: "SUSPENDED"`). 중지된 계정의 기존 세션은 다음 요청부터 인증되지 않고 로그인은 `403 ACCOUNT_UNAVAILABLE`이다.
- `reason`은 필수이며 1~500자다. 비어 있으면 `400 INVALID_REQUEST`다.
- 본인은 `400 SELF_SUSPEND_NOT_ALLOWED`, 관리자 계정이 아니거나 없으면 `404 ADMIN_ACCOUNT_NOT_FOUND`, 이미 중지된 계정은 `409 ADMIN_ACCOUNT_NOT_ACTIVE`, 해지된 계정은 `409 ADMIN_ACCOUNT_REVOKED`, 마지막 이용 중인 최고 관리자는 `409 LAST_SUPER_ADMIN`이다.
- 감사 로그 `ROLE_REVOKE`(사유, 상태 변경 전후).

### `POST /admin/accounts/{memberId}/unsuspend`

이용 중지한 관리자 계정을 다시 쓰게 한다. 본문 선택 `{ "reason": "복직" }`(500자 이하).

- 성공: `200 OK`, 계정 목록 항목 형식(`status: "ACTIVE"`).
- 이용 중지 상태가 아니면 `409 ADMIN_ACCOUNT_NOT_SUSPENDED`, 해지된 계정은 `409 ADMIN_ACCOUNT_REVOKED`다.
- 감사 로그 `MEMBER_UNSUSPEND`(사유, 상태 변경 전후, 역할 `ADMIN`).

### `PUT /admin/accounts/{memberId}/level`

```json
{ "level": "SUPER" }
```

- 성공: `200 OK`, 계정 목록 항목 형식. 같은 단계로 바꾸면 그대로 돌려주고 기록하지 않는다. 바뀐 권한은 대상의 다음 요청부터 적용된다.
- `level`이 없거나 `SUPER`·`OPERATOR`가 아니면 `400`이다. 본인은 `400 SELF_LEVEL_CHANGE_NOT_ALLOWED`, 해지된 계정은 `409 ADMIN_ACCOUNT_REVOKED`, 마지막 이용 중인 최고 관리자를 운영자로 내리면 `409 LAST_SUPER_ADMIN`이다.
- 감사 로그 `ADMIN_LEVEL_CHANGE`(권한 변경 전후).

### `PUT /admin/accounts/{memberId}/profile`

최고 관리자가 다른 관리자의 프로필을 고친다.

```json
{ "realName": "홍길동", "department": "고객지원팀", "workPhone": "" }
```

- 성공: `200 OK`, 계정 목록 항목 형식. `realName`(1~50자)·`department`(1~100자)는 필수, `workPhone`을 비우면 지운다.
- 해지된 계정은 `409 ADMIN_ACCOUNT_REVOKED`다. 감사 로그 `ADMIN_PROFILE_UPDATE`(관리자 내 계정과 같은 형식).

### `POST /admin/accounts/{memberId}/revoke`

퇴사·자격 상실로 관리자 계정을 해지한다. **되돌릴 수 없다.**

```json
{ "reason": "퇴사" }
```

- 성공: `200 OK`, 계정 목록 항목 형식(`status: "REVOKED"`, `revokedAt` 채움, `workPhone: null`). 계정은 이용 중지 상태가 되고 기존 세션은 모두 폐기되며 로그인은 `403 ACCOUNT_UNAVAILABLE`이다. 실명·소속은 감사 로그 식별용으로 남기고 업무 연락처는 지운다.
- `reason`은 필수이며 1~500자다. 본인은 `400 SELF_REVOKE_NOT_ALLOWED`, 이미 해지된 계정은 `409 ADMIN_ACCOUNT_REVOKED`, 마지막 이용 중인 최고 관리자는 `409 LAST_SUPER_ADMIN`이다.
- 해지된 계정은 다시 사용·권한 변경·이용 중지·해지 모두 `409 ADMIN_ACCOUNT_REVOKED`다. 같은 이메일로 다시 발급할 수 없다(`409 EMAIL_ALREADY_EXISTS`).
- 감사 로그 `ADMIN_ACCOUNT_REVOKE`(사유, 상태 변경 전후, 권한).

### 첫 관리자

API 시작 시 관리자가 한 명도 없고 `ADMIN_BOOTSTRAP_EMAIL`·`ADMIN_BOOTSTRAP_INITIAL_PASSWORD`가 모두 있을 때만 관리자 계정 1개를 최고 관리자로 만든다(실명·소속은 비어 있음). 같은 이메일의 일반 회원이 있거나 초기 비밀번호가 비밀번호 규칙에 맞지 않으면 만들지 않고 로그만 남긴다. 닉네임은 이메일 `@` 앞부분이다. 감사 로그 `ADMIN_BOOTSTRAP`의 수행자는 생성된 계정 자신이다. 첫 로그인 비밀번호 변경 규칙도 같다.

### 회원 관리

WF-ADM-08·[ADR-0087](../adr/0087-member-sanctions.md). 개인 이력·자소서·첨부·채용 사이트 세션은 보여 주지 않는다. 회원 목록·단건·상세 조회와 전체 이메일 보기는 [개인정보 조회 기록](#개인정보-조회-기록)에 남는다. 없는 회원은 `404 MEMBER_NOT_FOUND`다. **이메일은 가린 값**(`us**@example.com`, 아이디 앞 2글자 + `**`, 2글자 이하면 첫 글자 + `**`, 도메인 그대로)만 주고 전체 이메일은 보기 API로만 준다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/members?query&status&page&size` | 일반 회원(`USER`)만 최신 가입순. `query`는 이메일·닉네임 부분 일치(대소문자 무시, 전체 이메일로 검색 가능), `status`는 `ACTIVE`·`SUSPENDED`·`WITHDRAWN`이며 생략하면 거르지 않는다. `size`는 최대 50. 응답 `{ items, page, size, hasNext }` |
| `GET /admin/members/{memberId}` | 회원 한 명(항목 형식). 관리자 계정도 조회된다 |
| `GET /admin/members/{memberId}/detail` | 회원 상세 `{ member, sanctions[], receivedReports[], inquiries[] }`. 아래 형식 |
| `GET /admin/members/{memberId}/email` | 전체 이메일 `{ "email": "user@example.com" }`. 관리자가 '보기'를 누를 때만 부른다 |
| `POST /admin/members/{memberId}/suspend` | 제재. `{ "type": "SUSPEND_7D", "reason": "광고 도배" }`. 아래 제재 규칙 |
| `POST /admin/members/{memberId}/unsuspend` | 본문 선택 `{ "reason": "..." }`. `SUSPENDED` 일반 회원을 `ACTIVE`로 되돌리고, 현재 정지 기록에 해제 시각·해제자·사유(없으면 "관리자 해제")를 남긴다. 관리자 계정은 `400 ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN`(관리자 계정 API의 다시 사용을 쓴다) |

항목 형식:

```json
{
  "id": 12,
  "email": "us**@example.com",
  "nickname": "잡이스",
  "role": "USER",
  "status": "SUSPENDED",
  "createdAt": "2026-10-01T03:00:00Z",
  "suspendedAt": "2026-10-28T05:00:00Z",
  "suspendReason": "광고 도배",
  "suspendedUntil": "2026-11-04T05:00:00Z"
}
```

`suspendedUntil`은 정지 종료 시각이다. 정지 중인데 `null`이면 영구 정지다.

제재 규칙:

- `type`은 `WARNING`(경고) · `SUSPEND_3D` · `SUSPEND_7D` · `SUSPEND_30D` · `PERMANENT`(영구 정지)이고, 생략하면 `PERMANENT`다. `reason`은 필수이며 1~500자다(비면 `400 INVALID_REQUEST`). 해제 `reason`은 500자 이하다.
- 경고는 제재 기록만 남기고 상태를 바꾸지 않는다. 글·댓글도 숨기지 않는다. 감사 로그 `MEMBER_WARN`.
- 정지는 `SUSPENDED`로 바꾸고 기간 정지면 `suspendedUntil`을 지금 + 기간으로 둔다. 그 회원의 커뮤니티 글·댓글 중 접수 신고가 있는 것을 함께 숨기고 신고를 `RESOLVED`로 닫는다. 감사 로그 `MEMBER_SUSPEND`(변경 내용에 `sanctionType`·`suspendedUntil`).
- 기간 정지 중 다시 정지하면 기존 정지를 "새 정지로 대체"로 해제하고 새 기간을 지금부터 센다(변경 내용에 `replacedSanctionId`). 영구 정지 중에는 경고 외의 제재가 `409 MEMBER_PERMANENTLY_SUSPENDED`다(해제 후 다시 정지).
- 기간이 끝난 정지는 API가 기본 10분마다 자동 해제하고(`MEMBER_SANCTION_RELEASE_ENABLED`, `MEMBER_SANCTION_RELEASE_CRON`), 그 사이에 로그인하면 바로 해제한다. 자동 해제는 해제자 없이 제재 기록(`release_reason` "기간 만료")에만 남는다.
- 정지된 회원의 기존 세션은 다음 요청부터 인증되지 않고 로그인은 `403 ACCOUNT_SUSPENDED`다([자체 로그인](#post-authlogin) 참고).

회원 상세 형식(각 목록은 최근 50건):

```json
{
  "member": { "id": 12, "email": "us**@example.com", "status": "SUSPENDED", "...": "항목 형식" },
  "sanctions": [
    { "id": 3, "type": "SUSPEND_7D", "reason": "도배", "startedAt": "...", "endsAt": "...",
      "createdByNickname": "admin", "releasedAt": null, "releasedByNickname": null, "releaseReason": null }
  ],
  "receivedReports": [
    { "id": 9, "targetType": "MEMBER", "targetId": 12, "reason": "사칭 계정", "status": "RECEIVED", "createdAt": "..." }
  ],
  "inquiries": [
    { "id": 5, "inquiryNo": "INQ-20261105-0001", "type": "SERVICE", "status": "RECEIVED", "createdAt": "..." }
  ]
}
```

- `sanctions`의 `createdByNickname`이 `null`이면 표 도입 전 정지를 옮긴 기록이고, `releasedByNickname`이 `null`이면 기간 만료·새 정지로 대체다.
- `receivedReports`는 회원 직접 신고와 그 회원이 쓴 글(`POST`)·댓글(`COMMENT`) 신고다. 신고한 사람과 신고된 글 본문은 담지 않는다.
- `inquiries`에는 본문·첨부·답변 이메일을 담지 않는다.
- 정지로 숨긴 글·댓글마다 `REPORT_HIDE` 감사 로그(사유 `이용 정지에 따른 숨김`, 변경 내용 `bySuspension: true`)를 남기고, `MEMBER_SUSPEND` 변경 내용에 숨긴 수(`hiddenPosts`·`hiddenComments`)를 더한다. 이미 숨긴 글·댓글은 남은 접수 신고만 닫는다. 정지를 해제해도 자동으로 복구하지 않는다.
- 관리자 계정 제재는 `400 ADMIN_ACCOUNT_USE_ACCOUNT_SCREEN`(관리자 계정 API의 이용 중지를 쓴다). 탈퇴한 회원 제재는 `409 MEMBER_NOT_ACTIVE`, 정지되지 않은 회원 해제는 `409 MEMBER_NOT_SUSPENDED`다.
- 감사 로그 `MEMBER_WARN`·`MEMBER_SUSPEND`·`MEMBER_UNSUSPEND`(대상 `MEMBER`, 사유, 상태 변경 전후와 역할).

### 개인정보 조회 기록

[ADR-0088](../adr/0088-privacy-access-log.md). 관리자가 회원 목록·검색(`MEMBER_LIST`), 회원 단건·상세(`MEMBER_DETAIL`), 전체 이메일 보기(`MEMBER_EMAIL_VIEW`), 문의 상세(`INQUIRY_DETAIL`)를 조회하면 같은 요청에서 기록 1건을 남긴다. 기록에 실패하면 조회도 실패하고, 없는 대상(404)은 기록하지 않는다. 기록은 2년 보관 후 매일 04:10에 지워지며 수정·삭제 API는 없다.

#### `GET /admin/privacy-access-logs?from&to&adminId&action&page&size`

최고 관리자만 쓴다(운영자 `403 ACCESS_DENIED`). `from`·`to`는 한국 날짜 `YYYY-MM-DD`이고 `to`는 그날 끝까지 포함한다. `action`은 위 네 값, `size`는 기본 50·최대 100이다. 최신순.

```json
{
  "items": [
    {
      "id": 31,
      "createdAt": "2026-11-05T02:10:00Z",
      "adminId": 1,
      "adminNickname": "admin",
      "action": "MEMBER_LIST",
      "targetType": null,
      "targetId": null,
      "detail": "{\"query\":\"user1\",\"page\":0,\"memberIds\":[12]}",
      "clientIp": "203.0.113.7"
    }
  ],
  "page": 0,
  "size": 50,
  "hasNext": false
}
```

- `targetType`은 `MEMBER` · `INQUIRY`이고 목록 조회는 `null`이다(결과 회원 ID는 `detail`에 있다). 문의 상세의 `detail`에는 문의한 회원 ID(`memberId`)가 있다.
- `detail`은 JSON 문자열이며 이메일 원문·문의 본문은 담지 않는다.

## 공지사항 API

WF-ADM-10·SC-31. 공지 상태는 저장하지 않고 조회 시각으로 계산한다. `publishedAt`이 없으면 `DRAFT`(작성 중), 미래면 `SCHEDULED`(예약), 지났으면 `PUBLISHED`(게시 중)다. 본문은 HTML 없이 일반 텍스트이며 화면은 줄바꿈만 살린다.

### `GET /notices`

로그인 없이 호출한다. 게시 중인 공지만 상단 고정 먼저, 그다음 게시 시각 최신순으로 준다. `page`(기본 0), `size`(기본 20, 1~50으로 보정).

```json
{
  "items": [
    { "id": 3, "title": "서비스 점검 안내", "pinned": true, "publishedAt": "2026-10-28T01:00:00Z" }
  ],
  "page": 0,
  "size": 20,
  "hasNext": false
}
```

### `GET /notices/{noticeId}`

로그인 없이 호출한다. 응답은 목록 항목에 `body`를 더한 형식이다. 없거나 작성 중·예약 공지는 모두 `404 NOTICE_NOT_FOUND`다.

### 관리자 공지 API

관리자 세션이 필요하다([관리자 API](#관리자-api) 공통 규칙).

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/notices?page&size` | 작성 중·예약을 포함한 전체 공지를 ID 최신순으로. 삭제 대기 공지는 뺀다. 항목은 `id`·`title`·`pinned`·`status`·`publishedAt`·`updatedAt` |
| `GET /admin/notices/{id}` | 본문·상태·생성·수정 시각 포함 상세 |
| `POST /admin/notices` | 작성. 항상 작성 중으로 저장하고 `201 Created` |
| `PUT /admin/notices/{id}` | 제목·본문·상단 고정 수정. 게시 상태는 바꾸지 않는다. 작성 중·예약 공지만 가능하고 게시 중이면 `409 NOTICE_PUBLISHED_LOCKED`("게시 중인 게시글입니다.") |
| `DELETE /admin/notices/{id}` | 삭제. 작성 중·예약 공지만 가능하고 게시 중이면 `409 NOTICE_PUBLISHED_LOCKED`. `deleted_at`만 기록하고 `204 No Content`. 감사 로그는 남기지 않는다 |
| `POST /admin/notices/{id}/publish` | 게시. 본문 `{ "publishAt": "..." }`는 생략 가능하며 비었거나 지난 시각이면 지금, 미래면 예약. 작성 중·예약 공지만 가능하고 게시 중이면 `409 NOTICE_ALREADY_PUBLISHED`. 감사 로그 `NOTICE_PUBLISH` |
| `POST /admin/notices/{id}/unpublish` | 내리기. 게시 시각을 지워 작성 중으로 되돌린다. 작성 중이면 `409 NOTICE_NOT_PUBLISHED`. 감사 로그 `NOTICE_UNPUBLISH` |

작성·수정 요청은 `{ "title": "...", "body": "...", "pinned": false }`다. 제목은 앞뒤 공백 제거 후 1~200자, 본문은 공백만이 아닌 1~20,000자다. 없거나 삭제 대기인 공지는 모든 관리자 API에서 `404 NOTICE_NOT_FOUND`다. 감사 로그의 변경 내용에는 제목과 게시(또는 내리기 전) 시각을 남긴다. 게시 중인 공지는 내린 뒤 수정·삭제한다.

#### 공지 정리 작업

API가 매일 03:40(한국 시간)에 실행한다. 삭제한 지 10일(`NOTICE_DELETED_RETENTION`)이 지난 공지를 실제로 지운다. 복구 기능은 없으며, 보관 기간은 실수로 지운 공지를 DB에서 되살릴 수 있게 두는 기간이다. 시스템 동작이라 감사 로그 대신 서버 로그에 건수만 남긴다. `NOTICE_CLEANUP_ENABLED=false`면 실행하지 않는다.

## FAQ API

WF-SUP-01·WF-ADM-10. 분류는 `NEW_FEATURE`(신규 기능 가이드) · `TROUBLESHOOTING`(문제 해결 가이드) · `CUSTOM_USE`(맞춤 이용 가이드) · `SELF_SERVICE`(셀프 이용 가이드)이며 이 순서로 보여준다. 분류 안에서는 `sortOrder` 오름차순이다. FAQ는 삭제하지 않고 숨김(`published: false`)으로 내린다.

### `GET /faqs`

로그인 없이 호출한다. 게시된 FAQ 전체를 페이지 없이 준다.

```json
[
  { "id": 1, "category": "TROUBLESHOOTING", "question": "비밀번호를 잊었어요.", "answer": "..." }
]
```

### 관리자 FAQ API

관리자 세션이 필요하다([관리자 API](#관리자-api) 공통 규칙). 모든 변경은 감사 로그 `FAQ_EDIT`(대상 `FAQ`)에 남긴다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/faqs` | 숨김을 포함한 전체. 항목은 `id`·`category`·`question`·`answer`·`sortOrder`·`published`·`updatedAt` |
| `POST /admin/faqs` | 작성. 해당 분류의 맨 뒤에 추가하고 `201 Created`. 감사 로그 변경 내용은 `created`(분류·질문·게시 여부) |
| `PUT /admin/faqs/{id}` | 분류·질문·답변·게시 여부 수정. 게시/숨김도 이 요청으로 바꾼다. 분류를 바꾸면 새 분류의 맨 뒤로 간다. 바뀐 값이 없으면 감사 로그를 남기지 않는다. 감사 로그에는 분류·질문·게시 여부의 전후값과 답변 변경 여부(`"answer": "changed"`)만 남긴다 |
| `PUT /admin/faqs/order` | `{ "category": "...", "ids": [3, 1, 2] }`. 분류에 속한 FAQ id 전체를 원하는 순서로 보내면 1부터 다시 매긴다. 빠진 id·다른 분류 id·중복이 있으면 `400 FAQ_ORDER_MISMATCH`. 감사 로그 대상 ID는 분류 이름, 변경 내용은 전후 id 순서 |

작성·수정 요청은 `{ "category": "...", "question": "...", "answer": "...", "published": true }`다. 질문은 앞뒤 공백 제거 후 1~300자, 답변은 1~5,000자다. 없는 FAQ는 `404 FAQ_NOT_FOUND`, 알 수 없는 분류는 `400 INVALID_REQUEST`다.

## 문의 API

WF-SUP-02~04·WF-JOB-09. 로그인한 회원만 쓴다(로그인할 수 없는 사람의 문의는 보류, ADR-0072). 남의 문의·첨부는 모두 `404 INQUIRY_NOT_FOUND`다. 문의는 대화 방식이다([ADR-0073](../adr/0073-inquiry-conversation.md)). 첫 질문 뒤에 사용자 추가 질문과 관리자 답변이 시간순으로 쌓이고, 종료(`CLOSED`)된 문의에는 더 쓸 수 없다.

### `POST /inquiries`

`multipart/form-data`로 보낸다. CSRF 헤더가 필요하다.

| 부분 | 내용 |
| --- | --- |
| `inquiry` | `application/json` 부분. 아래 필드 |
| `attachments` | 선택. 이미지 파일 0~3개 |

```json
{
  "clientRequestId": "3f2b1c9e-8a7d-4e21-9f0a-2b6c5d4e3f10",
  "type": "JOB_POSTING",
  "content": "마감일이 원문과 달라요.",
  "replyEmail": "user@example.com",
  "privacyAgreed": true,
  "postingId": "Saramin-ABC",
  "postingUrl": "https://jobis.example/jobs/view/?id=Saramin-ABC"
}
```

| 필드 | 규칙 |
| --- | --- |
| `clientRequestId` | 웹이 문의 창을 열 때 만든 UUID. 같은 회원이 같은 값으로 다시 보내면 새로 접수하지 않고 처음 결과를 `200 OK`로 준다(새 접수는 `201 Created`). 대소문자는 구분하지 않는다 |
| `type` | `SERVICE`(서비스 이용) · `COVER_LETTER`(자기소개서 작성·관리) · `AUTO_APPLY`(지원서 자동 입력) · `JOB_POSTING`(채용공고) · `ACCOUNT`(계정·로그인) · `BUG_REPORT`(오류 신고) · `OTHER`(기타) |
| `content` | 앞뒤 공백 제거 후 1~5,000자 |
| `replyEmail` | 선택. 이메일 형식, 255자 이하. 비우거나 생략하면 `null`로 저장한다. 적으면 답변이 등록될 때 안내 메일(답변 본문 미포함)을 보낸다. 답변 자체는 앱의 내 문의 내역에서 확인한다 |
| `privacyAgreed` | `true`여야 한다 |
| `postingId`·`postingUrl` | 공고 오류 신고용. `type`이 `JOB_POSTING`일 때만 넣을 수 있고 URL은 http(s)만 허용한다 |
| 첨부 | PNG·JPEG·GIF·WebP만. 확장자·요청 형식이 아니라 파일 시그니처로 판별하고 저장 형식도 판별 결과로 정한다. 각 2MiB, 글당 최대 3개, 문의당 10개(대화 글 포함). 중앙 DB에 저장한다 |

응답은 `{ "id": 1, "inquiryNo": "INQ-20261028-0001", "status": "RECEIVED", "createdAt": "..." }`다. 접수번호의 날짜는 한국 날짜, 번호는 그날 접수 순서다.

주요 오류: 입력값 `400 INVALID_REQUEST`(`details`에 필드별 사유, 첨부 개수는 `attachments`), 형식이 다른 첨부 `400 UNSUPPORTED_ATTACHMENT_TYPE`, 2MiB 초과 `400 ATTACHMENT_TOO_LARGE`(multipart 한도를 넘으면 `413 ATTACHMENT_TOO_LARGE`), 같은 날 동시 접수가 계속 겹치면 `409 INQUIRY_BUSY`(같은 `clientRequestId`로 다시 보내면 된다).

### `GET /inquiries`

본인 문의를 최신순으로 준다. `page`(기본 0), `size`(기본 20, 1~50). 항목은 `id`·`inquiryNo`·`type`·`status`·`createdAt`·`answeredAt`이고 응답은 `{items, page, size, hasNext}`다. `status`는 `RECEIVED`(접수) · `IN_PROGRESS`(처리 중) · `ANSWERED`(답변 완료) · `CLOSED`(종료)다.

### `POST /inquiries/{inquiryId}/messages`

본인 문의에 이어서 묻는다. `multipart/form-data`로 `message`(JSON)와 선택 `attachments`(이미지 0~3개)를 보낸다.

```json
{ "clientRequestId": "8c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", "body": "추가로 궁금한 점이 있어요." }
```

- `clientRequestId`는 글 입력란을 열 때 만든 UUID다. 같은 값으로 다시 보내면 새로 저장하지 않고 처음 글을 `200 OK`로 준다(새 글은 `201 Created`).
- `body`는 앞뒤 공백 제거 후 1~5,000자다. 첨부 규칙은 첫 문의와 같고 문의 하나의 첨부가 10개를 넘으면 `400 INVALID_REQUEST`(`details.attachments`)다.
- 저장하면 문의 상태가 `RECEIVED`로 돌아가 관리자 접수 목록에 다시 올라온다.
- 종료된 문의는 `409 INQUIRY_CLOSED`다.
- 응답은 대화 글 하나: `{ id, authorType: "USER", body, createdAt, attachments[] }`.

### `GET /inquiries/{inquiryId}`

본인 문의 상세. 목록 항목에 다음을 더한다.

| 필드 | 내용 |
| --- | --- |
| `content`·`attachments` | 첫 질문과 그 첨부 `[{id, originalName, contentType, sizeBytes}]`. 파일 내용은 넣지 않는다 |
| `messages` | 첫 질문 뒤의 대화를 시간순으로. `[{id, authorType: "USER"|"ADMIN", body, createdAt, attachments[]}]`. 관리자 회원 ID는 넣지 않는다 |
| `replyEmail`·`postingId`·`postingUrl` | 접수 때 보낸 값(없으면 `null`) |
| `answeredAt`·`closedAt` | 첫 답변 시각, 종료 시각. 종료 후 30일 뒤 문의·대화·첨부가 삭제된다 |

### `GET /inquiries/{inquiryId}/attachments/{attachmentId}`

본인 문의의 첨부 이미지 원본(첫 질문·대화 글의 첨부 모두). 저장할 때 판별한 형식으로 응답하고 `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`를 붙인다.

## 관리자 문의 API

WF-ADM-09·[ADR-0073](../adr/0073-inquiry-conversation.md). 관리자 세션이 필요하다([관리자 API](#관리자-api) 공통 규칙). 없는 문의·첨부는 `404 INQUIRY_NOT_FOUND`다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/inquiries?status&type&page&size` | 최신순 목록. `status`·`type`은 생략하면 거르지 않는다. 항목은 `id`·`inquiryNo`·`type`·`status`·`memberId`·`replyEmail`·`createdAt`·`lastAnsweredAt`·`closedAt` |
| `GET /admin/inquiries/{id}` | 목록 항목에 `content`·`postingId`·`postingUrl`·`answeredAt`·`closedReason`, 첫 질문 첨부 `attachments`, 대화 `messages[{id, authorType, authorNickname, body, createdAt, attachments[]}]`를 더한다. `authorNickname`은 관리자 글에만 있다 |
| `GET /admin/inquiries/{id}/attachments/{attachmentId}` | 첨부 이미지 원본. 사용자 API와 같은 헤더(`nosniff`, `private, no-store`) |
| `POST /admin/inquiries/{id}/messages` | 답변. 사용자 추가 질문과 같은 multipart 형식(`message` JSON `{clientRequestId, body}` + 이미지 0~3개)과 규칙(재전송 시 처음 글 `200`, 종료 문의 `409 INQUIRY_CLOSED`, 문의당 첨부 10개). 저장하면 `ANSWERED`, 첫 답변이면 `answeredAt`, 항상 `lastAnsweredAt`을 갱신한다. 감사 로그 `INQUIRY_ANSWER`(대상 `INQUIRY`, 변경 내용은 글 ID·글자 수·첨부 수만이고 본문은 넣지 않는다). 새로 저장한 답변이면 [답변 알림](#문의-답변-알림)을 보낸다(재전송은 다시 알리지 않음) |
| `PUT /admin/inquiries/{id}/status` | `{ "status": "IN_PROGRESS", "reason": "..." }`. 아래 규칙. 감사 로그 `INQUIRY_STATUS`(전후 상태, 종료면 사유) |

### 문의 답변 알림

관리자 답변이 새로 저장되면 다음을 한다. 둘 다 답변 본문·문의 내용을 넣지 않는다. 문의한 회원이 탈퇴했으면 둘 다 보내지 않는다.

- **서비스 알림:** 답변과 같은 트랜잭션에서 `notification`에 `INQUIRY_ANSWERED` 1건을 만든다(제목 "문의에 답변이 등록되었어요", 메시지에 접수번호). [알림 API](favorites-notifications.md) 응답의 `inquiryId`로 고객센터 1:1 문의(`/support/?tab=inquiry&inquiry={id}`)로 이동한다. 이 알림의 `postingId`·`targetStatus`는 `null`이다. 문의가 보관 기간 뒤 삭제되면 알림도 함께 지운다.
- **안내 메일:** 문의에 `replyEmail`이 있을 때만 답변 저장(커밋) 뒤 "[Jobis] 문의에 답변이 등록되었습니다" 메일을 보낸다. 링크는 위 고객센터 주소다. `INQUIRY_ANSWER_MAIL_ENABLED=true`와 `INQUIRY_ANSWER_MAIL_FROM`·`SMTP_HOST`가 있어야 보내고, 발송에 실패해도 답변은 성공이며 서버 로그에 문의 ID와 오류 유형만 남긴다.

상태 변경 규칙:

- `RECEIVED` ⇄ `IN_PROGRESS`는 자유롭게 바꾼다. 같은 상태로 바꾸면 아무것도 하지 않는다.
- `CLOSED`는 어느 상태에서든 가능하지만 `reason`(1~500자)이 필수다. 비어 있으면 `400 INVALID_REQUEST`(`details.reason`). `closedAt`·`closedReason`이 기록되고 이때부터 보관 기간을 센다.
- `ANSWERED`로는 바꿀 수 없다(`400`, 답변을 등록하면 바뀐다). `ANSWERED` 문의를 `RECEIVED`·`IN_PROGRESS`로 되돌리면 `409 INVALID_STATUS_CHANGE`(사용자가 추가로 물으면 자동으로 접수로 돌아간다).
- `CLOSED` 문의는 바꿀 수 없다(`409 INQUIRY_CLOSED`).

### 정리 작업

API가 매일 03:30(한국 시간)에 실행한다. 마지막 답변 뒤 7일(`INQUIRY_AUTO_CLOSE_AFTER`) 동안 사용자 응답이 없는 `ANSWERED` 문의를 `CLOSED`(사유 "자동 종료")로 바꾸고, 탈퇴한 회원의 미종료 문의를 `CLOSED`(사유 "회원 탈퇴")로 바꾸며, 종료 후 30일(`INQUIRY_RETENTION`)이 지난 문의를 첨부·대화와 함께 삭제한다. 탈퇴해도 문의를 바로 지우지 않고 다른 문의와 같이 종료 후 30일을 여유 기간으로 둔다. 시스템 동작이라 감사 로그 대신 서버 로그에 건수만 남긴다. `INQUIRY_CLEANUP_ENABLED=false`면 실행하지 않는다.

## 관리자 신고 API

WF-ADM-13·SC-34. 관리자 세션이 필요하다([관리자 API](#관리자-api) 공통 규칙). 같은 대상(`targetType`, `targetId`)에 들어온 신고를 한 묶음으로 보고 접수(`RECEIVED`) 신고를 한 번에 처리한다. `targetType`은 `POST`·`COMMENT`·`MEMBER`다. 처리 사유는 신고 행에 칸이 없어 감사 로그에 남기고, 신고 행에는 처리자(`handledBy`)·처리 시각(`handledAt`)을 기록한다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /admin/reports?status&targetType&page&size` | 묶음 목록. `status`는 생략하면 `RECEIVED`이고, 그 상태의 신고만 묶는다. 마지막 신고 순, `size`는 최대 50. 응답 `{ items, page, size, hasNext }` |
| `GET /admin/reports/{targetType}/{targetId}` | 묶음 상세. 대상 요약, 원문 `body`(글·댓글, 숨긴 것도 보인다), 댓글이면 `postTitle`, 접수 신고 수 `pendingCount`, 모든 상태의 신고 `reports[{id, reporterId, reporterNickname, reason, status, createdAt, handledBy, handledByNickname, handledAt}]`(최신순). 신고가 없으면 `404 REPORT_NOT_FOUND` |
| `POST /admin/reports/{POST\|COMMENT}/{id}/hide` | 글·댓글을 숨기고 접수 신고를 `RESOLVED`로 닫는다. 댓글이면 글의 `commentCount`에서 1을 뺀다. 감사 로그 `REPORT_HIDE` |
| `POST /admin/reports/{POST\|COMMENT}/{id}/restore` | 숨긴 글·댓글을 다시 보이게 한다. 댓글이면 `commentCount`에 1을 더한다. 신고 상태는 바꾸지 않는다. 감사 로그 `REPORT_RESTORE` |
| `POST /admin/reports/MEMBER/{memberId}/suspend-member` | 신고된 회원을 제재하고 접수 신고를 `RESOLVED`로 닫는다. 본문은 회원 관리 제재와 같은 `{ "type": "...", "reason": "..." }`(`type` 생략 시 영구 정지)이고 규칙·오류도 [회원 관리](#회원-관리)와 같다. 감사 로그는 `MEMBER_WARN` 또는 `MEMBER_SUSPEND` 하나이며 변경 내용에 처리한 신고 수(`reports`)를 더한다. 정지면 신고 접수된 글·댓글도 함께 숨기고, 경고면 숨기지 않는다 |
| `POST /admin/reports/{targetType}/{targetId}/reject` | 조치하지 않고 접수 신고를 `REJECTED`로 닫는다. 감사 로그 `REPORT_REJECT` |

목록 항목:

```json
{
  "targetType": "COMMENT",
  "targetId": 31,
  "reportCount": 2,
  "firstReportedAt": "2026-10-28T01:00:00Z",
  "lastReportedAt": "2026-10-28T03:00:00Z",
  "target": {
    "exists": true,
    "summary": "댓글 본문 앞 80자…",
    "postId": 7,
    "memberId": 12,
    "memberNickname": "글쓴이",
    "memberEmail": "wr**@example.com",
    "memberStatus": "ACTIVE",
    "hidden": false,
    "authorDeleted": false
  }
}
```

- `target.authorDeleted`는 작성자가 글을 삭제(숨김)했는지다. 댓글이면 댓글이 달린 글 기준이고 사용자는 항상 `false`다.
- `target.summary`는 글 제목, 댓글 본문 앞부분, 사용자 닉네임이다. `postId`는 글이면 자신, 댓글이면 달린 글이다. `memberId`는 글·댓글 작성자 또는 신고된 사용자다. `memberEmail`은 회원 관리와 같은 규칙으로 가린 값이고 전체 이메일은 `GET /admin/members/{memberId}/email`로 본다([ADR-0087](../adr/0087-member-sanctions.md)). 대상 행이 없으면 `exists: false`이고 나머지는 비어 있다.
- 처리 요청 본문은 `{ "reason": "..." }`이며 1~500자 필수다. 비어 있으면 `400 INVALID_REQUEST`다.
- 접수 신고가 없으면 `409 NO_PENDING_REPORTS`다(복구 제외). 이미 숨긴 대상을 숨기면 `409 ALREADY_HIDDEN`, 숨기지 않은 대상을 복구하면 `409 NOT_HIDDEN`이다. 다른 경로로 이미 숨기거나 정지한 대상에 남은 신고는 조치 없음으로 정리한다.
- 사용자 신고에 숨김·복구를 요청하면 `400 REPORT_ACTION_NOT_SUPPORTED`다. 사용자 정지 해제는 회원 관리에서 한다.
- 감사 로그 대상 종류는 글 `COMMUNITY_POST`, 댓글 `COMMUNITY_COMMENT`, 사용자 `MEMBER`다. 변경 내용에는 처리한 신고 수와 숨김 전후, 댓글이면 글 ID만 넣고 본문은 넣지 않는다.

## 커뮤니티 API

정책 기준은 [요구사항 5.14.1절](../requirements.md)이다. 작성자는 `author.memberId`와 `author.nickname`(가명), `author.withdrawn`만 내려주고 이메일 등 개인 정보는 응답에 넣지 않는다. 탈퇴한 회원의 글·댓글은 남고 작성자는 `{ "memberId": null, "nickname": "탈퇴한 사용자", "withdrawn": true }`로 내려준다. 피드·인기글·상세·사용자별·주제별 목록의 글 항목에는 주제 `topic: { id, name }`이 있고 주제가 없으면 `null`이다(WF-CMT-07). 숨긴 글·작성자가 삭제한 글과 조회자가 차단한 회원의 글은 모든 목록에서 빠지고, 상세·댓글·투표·좋아요에서는 없는 글처럼 `404 POST_NOT_FOUND`다. 조회자가 차단한 회원의 댓글은 댓글 목록에서 빠진다. 글의 `commentCount`는 차단과 관계없이 전체 댓글 수다.

### `GET /community/posts`

인증 선택. 피드 목록을 정렬해 페이지 단위로 조회한다.

| 파라미터 | 기본값 | 내용 |
| --- | --- | --- |
| `sort` | `POPULAR` | `POPULAR`(좋아요 수) · `VIEWS`(조회 수) · `COMMENTS`(댓글 수) · `LATEST`(작성 시각). 모두 내림차순, 같으면 최신 글 우선 |
| `page` | `0` | 0부터 시작. 음수는 0으로 본다 |
| `size` | `20` | 1~50으로 보정한다 |

```json
{
  "items": [
    {
      "id": 12,
      "type": "POLL",
      "title": "면접 꼬리질문 폭격 vs 아무 질문도 안 함",
      "bodyPreview": "둘 중 하나라면 어느 쪽이 더 나을까요?",
      "author": { "memberId": 3, "nickname": "무서운 모기", "withdrawn": false },
      "topic": { "id": 4, "name": "삼성전자" },
      "likeCount": 1,
      "commentCount": 0,
      "viewCount": 77,
      "createdAt": "2026-10-23T02:00:00Z",
      "likedByMe": false
    }
  ],
  "page": 0,
  "size": 20,
  "hasNext": true,
  "limited": false
}
```

- `bodyPreview`는 본문 앞 300자다.
- `likedByMe`는 조회자가 좋아요한 글인지다. 비로그인은 항상 `false`다.
- 비로그인이면 `page`·`size`를 무시하고 선택한 정렬의 상위 4개만 응답하며 `limited: true`, `hasNext: false`다.
- 알 수 없는 `sort`는 `400 INVALID_REQUEST`이고 `details.sort`에 사유를 담는다.

### `GET /community/posts/search`

로그인 필요. 제목·본문·주제 이름에서 검색어를 찾아 최신순(`createdAt` 내림차순, 같으면 `id` 내림차순)으로 페이지 단위 조회한다(S15P31B103-288, WF-CMT-01). 띄어쓰기는 무시하고, 자판을 잘못 두고 친 검색어도 함께 찾으며, 결과가 없으면 이름이 비슷한 주제를 제안한다([EXP-0178](../records/experiments/0178-community-search-typing-tolerance.md)). 웹은 피드 목록 자리에서 결과를 보여 주고 검색어를 주소 `/community?q=`에 둔다.

| 파라미터 | 기본값 | 내용 |
| --- | --- | --- |
| `q` | 없음 | 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한 뒤 2~50자. 대소문자와 띄어쓰기를 구분하지 않고(양쪽 공백을 지우고 비교), `%`·`_`도 문자 그대로 찾는다 |
| `page` | `0` | 0부터 시작. 음수는 0으로 본다 |
| `size` | `20` | 1~50으로 보정한다 |

- 응답은 `GET /community/posts`와 같은 항목에 두 필드가 더해진다. `limited`는 항상 `false`다.

```json
{
  "items": [],
  "page": 0,
  "size": 20,
  "hasNext": false,
  "limited": false,
  "alternateQuery": null,
  "suggestions": [{ "id": 4, "name": "삼성전자" }]
}
```

- `alternateQuery`: 자판을 바꿔 함께 찾은 검색어다. 영문 자판 글자만 있고 두벌식으로 바꾸면 완성 음절만 나오면 한글(`tkrhk` → `사과`), 한글 낱자(ㄱ~ㅣ)가 섞여 있으면 자판 글자(`ㅓㅁㅍㅁ` → `java`)로 바꾼다. 완성된 한글 단어는 바꾸지 않고, 바꾼 결과가 공백을 빼고 2자 미만이면 쓰지 않는다. 없으면 `null`이다.
- `suggestions`: 첫 페이지 결과가 없을 때만, 보이는 글이 있는 주제 중 공백을 빼고 소문자로 맞춘 이름과 검색어의 자모 편집 거리가 `max(1, 짧은 쪽 자모 수 / 5)` 이하인 주제를 가까운 순·글이 많은 순으로 최대 3개 준다. 같은 이름은 제안하지 않는다. 결과가 있으면 빈 배열이다.
- 피드와 같이 관리자가 숨긴 글, 작성자가 삭제한 글, 조회자가 차단한 회원의 글을 뺀다. 탈퇴한 회원의 글은 남고 작성자는 "탈퇴한 사용자"다.
- 검색어 길이가 맞지 않으면 `400 INVALID_REQUEST`, `details.q`. 비로그인은 `401 AUTHENTICATION_REQUIRED`.
- 본문 부분 일치(`LIKE %q%`)라 글이 아주 많아지면 느려질 수 있다. 전문 검색 인덱스는 두지 않는다.

### `GET /community/posts/popular`

인증 선택. 사이드바의 "지금 인기 있는 글"이다. 최근 48시간 안에 작성된 글을 감쇠 점수 내림차순(같으면 최신 글 우선)으로 최대 10개 응답한다. 감쇠 점수는 `(좋아요×3 + 댓글×2 + 조회×1) × 0.5^(작성 후 경과 시간 / 24시간)`이라 점수가 같으면 최근 글이 앞서고, 점수가 조금 낮은 최근 글이 오래된 글보다 앞설 수 있다(S15P31B103-288). 서버는 기본 점수 상위 200개 후보에서 감쇠 점수를 계산한다. 응답 형식은 바뀌지 않는다.

| 쿼리 | 기본값 | 설명 |
| --- | --- | --- |
| `topicId` | 없음 | 주면 그 주제의 글만 같은 기준(48시간·감쇠·차단·관리자 숨김·작성자 삭제)으로 고른다(WF-CMT-07, S15P31B103-288). 없는 주제는 `404 TOPIC_NOT_FOUND`, 숫자가 아니면 `400 INVALID_REQUEST`다 |

```json
{
  "items": [
    {
      "id": 12,
      "type": "NORMAL",
      "title": "증권사 면접",
      "author": { "memberId": 3, "nickname": "선생님 딱새", "withdrawn": false },
      "topic": null,
      "likeCount": 5,
      "commentCount": 2,
      "viewCount": 40
    }
  ]
}
```

### `POST /community/posts`

로그인과 CSRF 헤더가 필요하다. 글 또는 투표를 작성한다. 작성자는 요청 본문이 아니라 세션의 회원으로 기록한다. 글 수정은 없고 본인 글은 `DELETE`로 삭제(숨김)할 수 있다.

```json
{
  "type": "POLL",
  "title": "서류 광탈 vs 최종 불합",
  "body": "",
  "options": ["서류 광탈", "최종 불합"],
  "topicName": "삼성전자"
}
```

| 필드 | 규칙 |
| --- | --- |
| `type` | `NORMAL`(일반 글) 또는 `POLL`(투표) |
| `title` | 앞뒤 공백 제거 후 1~100자. 투표 글은 질문 |
| `body` | 앞뒤 공백 제거. 일반 글 1~5,000자, 투표 글 0~5,000자(생략 가능) |
| `options` | 투표 글만. 앞뒤 공백 제거 후 각 1~100자, 2~5개, 같은 문구 중복 불가. 일반 글에 넣으면 오류 |
| `topicName` | 선택. 주제 이름(WF-CMT-07). 앞뒤 공백을 지우고 연속 공백을 1칸으로 정리한 뒤 1~30자, 글자·숫자·공백과 `· & - + .`만. 공백을 뺀 소문자가 같은 주제가 있으면 재사용하고 없으면 만든다. 생략·빈 값이면 주제 없음 |

- 성공: `201 Created`, `{ "id": 13 }`.
- 입력값 오류: `400 INVALID_REQUEST`, `details`에 필드별 사유(`title`, `body`, `options`, `topicName`). JSON 형식 오류·알 수 없는 `type`도 `400 INVALID_REQUEST`다.
- 도배 방지: `429 COMMUNITY_RATE_LIMITED`. 입력값이 올바를 때만 검사한다. [도배 방지](#커뮤니티-도배-방지)를 따른다.
- 비로그인: `401 AUTHENTICATION_REQUIRED`. CSRF 헤더 누락: `403`.

### `GET /community/posts/{postId}`

로그인 필요. 글 상세를 조회한다. 조회 수는 같은 회원이 같은 글을 한국 날짜(KST 자정 기준) 하루에 한 번만 1 오르고, 작성자 본인의 조회는 세지 않는다(S15P31B103-288). 응답의 `viewCount`는 반영한 뒤의 값이다.

- 그날 첫 조회인지는 조회 기록(`community_post_view`)으로 판단한다. 같은 회원이 동시에 여러 번 열어도 한 번만 센다.
- 보이지 않는 글(`404 POST_NOT_FOUND`)은 조회 기록을 남기지 않는다.
- 조회 기록은 7일(`COMMUNITY_VIEW_RETENTION`, 기본 `P7D`) 보관한다. 매일 03:50(한국 시간, `COMMUNITY_VIEW_CLEANUP_CRON`) 정리 작업이 오늘과 이전 7일보다 오래된 날짜의 기록을 지우며, 이미 반영된 조회 수는 그대로 둔다. `COMMUNITY_VIEW_CLEANUP_ENABLED=false`면 실행하지 않는다.
- 회원이 탈퇴하면 그 회원의 조회 기록을 함께 지운다. 조회 수는 그대로 남는다.

```json
{
  "id": 12,
  "type": "POLL",
  "title": "서류 광탈 vs 최종 불합",
  "body": "",
  "author": { "memberId": 3, "nickname": "무서운 모기", "withdrawn": false },
  "topic": { "id": 4, "name": "삼성전자" },
  "likeCount": 4,
  "commentCount": 2,
  "viewCount": 78,
  "createdAt": "2026-10-23T02:00:00Z",
  "likedByMe": true,
  "poll": {
    "options": [
      { "id": 31, "label": "서류 광탈", "voteCount": 3 },
      { "id": 32, "label": "최종 불합", "voteCount": 5 }
    ],
    "myOptionId": 32,
    "totalVotes": 8
  }
}
```

- `poll`은 투표 글만 있고 일반 글은 `null`이다.
- 투표 결과(`voteCount`, `totalVotes`)는 조회자가 투표한 뒤에만 채운다. 투표 전에는 `myOptionId`와 함께 `null`이다.
- 없는 글·숨긴 글·작성자가 삭제한 글은 `404 POST_NOT_FOUND`다.

### `DELETE /community/posts/{postId}`

로그인 필요. 본인 글을 삭제(숨김)한다. 행은 지우지 않고 `author_deleted_at`만 기록하며 되돌리기는 없다. 응답은 `204 No Content`다.

- 남의 글이면 `403 NOT_POST_AUTHOR`, 없는 글이면 `404 POST_NOT_FOUND`다.
- 이미 삭제한 글이나 관리자가 숨긴 본인 글도 `204`다. 관리자가 신고를 복구해도 작성자 삭제는 유지된다.
- 삭제한 글은 피드·인기글·상세·댓글·투표·좋아요·사용자별 목록·신고에서 숨긴 글과 같이 다룬다.
- 댓글 삭제 API는 없다.

### `GET /community/posts/{postId}/comments`

로그인 필요. 오래된 댓글부터 `page`(기본 0)·`size`(기본 20, 1~50) 단위로 조회한다.

```json
{
  "items": [
    {
      "id": 7,
      "body": "저도 비슷한 경험이 있어요.",
      "author": { "memberId": 5, "nickname": "읽는 펭귄", "withdrawn": false },
      "createdAt": "2026-10-23T03:00:00Z"
    }
  ],
  "page": 0,
  "size": 20,
  "hasNext": false
}
```

### `POST /community/posts/{postId}/comments`

로그인·CSRF 필요. `{ "body": "댓글" }`. 앞뒤 공백 제거 후 1~1,000자. 성공하면 `201 Created`와 작성한 댓글(목록 항목과 같은 형식)을 응답하고 글의 `commentCount`가 1 오른다. 댓글 수정·삭제는 없다. 입력값 오류는 `400 INVALID_REQUEST`(`details.body`), 없는 글은 `404 POST_NOT_FOUND`, 도배 방지에 걸리면 `429 COMMUNITY_RATE_LIMITED`다([도배 방지](#커뮤니티-도배-방지)). 저장한 댓글은 글쓴이에게 [댓글 알림](#커뮤니티-댓글-알림)을 남긴다.

### 커뮤니티 댓글 알림

S15P31B103-291. 댓글을 저장한 같은 트랜잭션에서 글쓴이에게 공용 알림(`notification`, 종류 `COMMUNITY_COMMENT`)을 남긴다. 실시간 푸시는 없고 [알림 API](favorites-notifications.md)로 본다.

- 만들지 않는 경우: 글쓴이 본인의 댓글, 글쓴이가 댓글 쓴 회원을 차단한 경우, 탈퇴한 글쓴이. 정지된 글쓴이에게는 만든다.
- 안 읽은 동안 같은 글의 댓글은 한 건으로 묶는다. 새 댓글이 오면 개수를 다시 세고 알림 시각을 갱신해 목록 맨 위로 올린다. 그 글의 댓글 알림을 읽은 뒤 달린 댓글은 새 알림 한 건이 된다. 개수는 마지막으로 읽은 뒤 달린 남의 댓글 수이며 관리자가 숨긴 댓글과 글쓴이가 차단한 회원의 댓글은 세지 않는다.
- 문구: 제목 "내 글에 새 댓글이 달렸어요", 메시지 "‘{글 제목 앞 30자}’에 새 댓글 {N}개". 알림 문구는 저장 시점에 고정되므로 댓글 본문과 작성자 가명은 넣지 않는다.
- 회원·글·마지막으로 읽은 시각으로 알림 ID를 정해 동시에 댓글이 달려도 한 건만 남는다. 이때 개수가 한 박자 늦게 보일 수 있다.
- 탈퇴하면 그 회원의 알림을 지운다(기존 정책). `post_id`에는 외래 키를 두지 않는다(글은 숨김·작성자 삭제로만 처리한다).

### 커뮤니티 도배 방지

S15P31B103-288. 글 작성(`POST /community/posts`)과 댓글 작성(`POST /community/posts/{postId}/comments`)에 적용한다. 한국 날짜(KST 자정 기준)로 하루를 센다. 이미 저장된 글·댓글·주제를 세며, 숨김·작성자 삭제한 글과 숨긴 댓글도 센다(삭제로 한도가 돌아오지 않는다).

| 사유(`details.reason`) | 기본 기준 | 설정 |
| --- | --- | --- |
| `POST_INTERVAL` | 같은 회원의 글은 30초에 1개 | `COMMUNITY_POST_INTERVAL` |
| `POST_DAILY_LIMIT` | 글 하루 20개 | `COMMUNITY_POST_DAILY_LIMIT` |
| `DUPLICATE_POST` | 24시간 안에 같은 제목·본문(앞뒤 공백 제거·연속 공백과 줄바꿈을 한 칸으로 본 값)의 글 금지 | `COMMUNITY_DUPLICATE_POST_WINDOW` |
| `TOPIC_DAILY_LIMIT` | 새 주제 하루 5개. 있는 주제를 고르는 것은 제한하지 않는다. `details.topicName`에도 같은 문구를 넣는다 | `COMMUNITY_TOPIC_DAILY_LIMIT` |
| `COMMENT_INTERVAL` | 같은 회원의 댓글은 10초에 1개 | `COMMUNITY_COMMENT_INTERVAL` |
| `COMMENT_DAILY_LIMIT` | 댓글 하루 100개 | `COMMUNITY_COMMENT_DAILY_LIMIT` |
| `DUPLICATE_COMMENT` | 같은 글에 10분 안에 같은 내용의 댓글 금지 | `COMMUNITY_DUPLICATE_COMMENT_WINDOW` |

```json
{
  "code": "COMMUNITY_RATE_LIMITED",
  "message": "글은 30초에 한 번 쓸 수 있어요. 잠시 후 다시 등록해 주세요.",
  "timestamp": "2026-11-11T05:00:10Z",
  "details": { "reason": "POST_INTERVAL", "retryAfterSeconds": "20" }
}
```

- `retryAfterSeconds`는 다시 쓸 수 있을 때까지 남은 초(문자열, 1 이상)다. 하루 한도는 다음 KST 자정까지다. `Retry-After` 헤더는 보내지 않는다.
- 웹은 `message`를 글쓰기·댓글 입력란 아래에 그대로 보여 준다.
- `COMMUNITY_RATE_LIMIT_ENABLED=false`면 검사하지 않는다. 동시에 들어온 두 요청이 함께 통과할 수는 있다(저장된 행을 세는 방식).

### `GET /community/posts/{postId}/poll`

로그인 필요. 투표 현황만 조회한다. 형식은 글 상세의 `poll`과 같다. 투표 글이 아니면 `400 NOT_A_POLL`이다.

### `POST /community/posts/{postId}/votes`

로그인·CSRF 필요. `{ "optionId": 32 }`. 1인 1표이며 변경·취소는 없다. 성공하면 결과가 채워진 투표 현황을 응답한다.

- 이미 투표했으면 `409 ALREADY_VOTED`.
- 이 투표의 선택지가 아니면 `400 INVALID_REQUEST`(`details.optionId`). 투표 글이 아니면 `400 NOT_A_POLL`.

### `POST /community/posts/{postId}/likes` · `DELETE /community/posts/{postId}/likes`

로그인·CSRF 필요. 좋아요·취소. 같은 요청을 반복해도 결과가 같다. 응답은 `{ "liked": true, "likeCount": 5 }`이다. `likeCount`는 인기순 정렬 기준이다.

### `GET /community/me/comments`

로그인 필요. 내 댓글을 최신순(`createdAt` 내림차순, 같으면 `id` 내림차순)으로 페이지 단위 조회한다(S15P31B103-288). 웹의 내 활동(`/community/activity/?tab=comments`)에서 쓴다.

| 파라미터 | 기본값 | 내용 |
| --- | --- | --- |
| `page` | `0` | 0부터 시작. 음수는 0으로 본다 |
| `size` | `20` | 1~50으로 보정한다 |

```json
{
  "items": [
    {
      "id": 31,
      "body": "저도 같은 질문 받았어요",
      "createdAt": "2026-11-11T05:00:00Z",
      "post": { "id": 12, "type": "NORMAL", "title": "증권사 면접" }
    }
  ],
  "page": 0,
  "size": 20,
  "hasNext": false
}
```

- 관리자가 숨긴 댓글은 뺀다. 원글이 관리자 숨김·작성자 삭제이거나 조회자가 차단한 회원의 글이면 그 댓글도 뺀다(눌러도 없는 글이 나오지 않게 한다).
- `body`는 앞 300자다. 비로그인은 `401 AUTHENTICATION_REQUIRED`.

### `GET /community/me/likes`

로그인 필요. 내가 좋아요한 글을 좋아요를 누른 순(최신 먼저, 같으면 글 `id` 내림차순)으로 페이지 단위 조회한다(S15P31B103-288). 파라미터와 응답은 `GET /community/posts`와 같고 `likedByMe`는 항상 `true`, `limited`는 항상 `false`다. 피드와 같이 관리자가 숨긴 글, 작성자가 삭제한 글, 조회자가 차단한 회원의 글은 뺀다. 좋아요를 취소한 글은 나오지 않는다.

내 글은 별도 API 없이 `GET /community/members/{내 회원 ID}/posts`를 쓴다.

### `GET /community/members/{memberId}/posts`

로그인 필요. 한 사용자가 쓴 글을 최신순으로 `page`(기본 0)·`size`(기본 20, 1~50) 단위로 조회한다. 숨긴 글과 작성자가 삭제한 글은 빠진다. 글 항목 형식은 피드 목록과 같다.

```json
{
  "member": { "memberId": 3, "nickname": "무서운 모기", "withdrawn": false },
  "items": [],
  "page": 0,
  "size": 20,
  "hasNext": false,
  "blocked": false
}
```

- `member`는 ID와 가명(닉네임)만 담고 이메일 등 개인 정보는 넣지 않는다.
- 조회자가 차단한 사용자면 `blocked: true`이고 `items`는 비어 있다.
- 없는·탈퇴한 회원은 `404 MEMBER_NOT_FOUND`다.

### `GET /community/topics`

로그인 필요. 주제 자동완성이다. `q`를 정리(공백·소문자)한 값을 포함하는 주제를 보이는 글이 많은 순, 같으면 이름순으로 `limit`(기본 10, 1~10)개까지 응답한다.

```json
[
  { "id": 4, "name": "삼성전자", "postCount": 12 },
  { "id": 9, "name": "삼성전기", "postCount": 4 }
]
```

- `postCount`는 관리자가 숨긴 글과 작성자가 삭제한 글을 뺀 수다. 글이 0개인 주제도 재사용 후보로 나온다.
- `q`가 비었거나 주제에 쓸 수 없는 문자가 있으면 빈 배열이다.

### `GET /community/topics/{topicId}`

로그인 필요. 주제 정보 `{ "id": 4, "name": "삼성전자", "postCount": 12 }`. 없는 주제는 `404 TOPIC_NOT_FOUND`다.

### `GET /community/topics/{topicId}/posts`

로그인 필요. 주제별 글 목록이다. 파라미터(`sort` 기본 `POPULAR`, `page`, `size`)와 응답 형식은 [피드 목록](#get-communityposts)과 같고 `limited`는 항상 `false`다. 조회자가 차단한 회원의 글, 관리자가 숨긴 글, 작성자가 삭제한 글은 빠진다. 없는 주제는 `404 TOPIC_NOT_FOUND`다.

### `GET /community/blocks`

로그인 필요. 내가 차단한 사용자 목록이다. 최근 차단순이며 페이지를 나누지 않는다.

```json
{
  "items": [
    { "memberId": 5, "nickname": "불편한 사람", "blockedAt": "2026-10-26T01:00:00Z" }
  ]
}
```

### `POST /community/blocks`

로그인·CSRF 필요. `{ "memberId": 5 }`. 단방향 차단이며 차단한 사람에게만 상대의 글·댓글이 보이지 않는다. 이미 차단했으면 기존 차단을 그대로 응답한다(`200`, 목록 항목과 같은 형식). 자기 자신은 `400 CANNOT_BLOCK_SELF`, 없는·탈퇴한 회원은 `404 MEMBER_NOT_FOUND`다.

### `DELETE /community/blocks/{memberId}`

로그인·CSRF 필요. 차단 해제. 이미 해제된 상태여도 `204 No Content`다.

### `POST /community/reports`

로그인·CSRF 필요. 글·댓글·사용자를 신고한다. 접수(`RECEIVED`) 상태로 저장하며 처리는 관리자 신고 관리(WF-ADM-13)에서 한다.

```json
{ "targetType": "POST", "targetId": 12, "reason": "[욕설·비방] 심한 표현이 있어요." }
```

| 필드 | 규칙 |
| --- | --- |
| `targetType` | `POST` · `COMMENT` · `MEMBER` |
| `targetId` | 글·댓글·회원 ID. 없거나 숨긴 대상은 `404 POST_NOT_FOUND` · `COMMENT_NOT_FOUND` · `MEMBER_NOT_FOUND` |
| `reason` | 앞뒤 공백 제거 후 1~500자. 화면은 `[사유 분류] 상세 내용` 형식으로 보낸다 |

- 성공: `201 Created`, `{ "id": 3 }`.
- 같은 대상을 다시 신고하면 `409 ALREADY_REPORTED`, 내 글·댓글이나 자기 자신은 `400 CANNOT_REPORT_SELF`다.

## 공통 오류 예시

```json
{
  "code": "INVALID_CREDENTIALS",
  "message": "이메일 또는 비밀번호가 올바르지 않습니다. 여러 번 틀리면 15분 동안 로그인이 제한됩니다."
}
```

현재 인증 외 비즈니스 API 계약은 각 담당 기능 구현 전에 이 문서에 추가한다. 클라이언트가 보낸 `memberId`를 권한 근거로 사용하지 않고 인증 세션의 회원 ID를 사용한다.

## 즐겨찾기와 알림 API

즐겨찾기·마감 알림의 인증, 요청·응답, 오류, 발생·중복 기준은 [즐겨찾기와 알림 계약](favorites-notifications.md)을 따른다.

## 이력 첨부자료 API

`/career-materials`의 등록·조회·수정·파일 교체·미리보기·다운로드·휴지통·복원은 [이력 첨부자료 계약](career-materials.md)을 따른다. 서버에는 암호화한 파일 원본을, MySQL에는 회원별 경로·정보·해시·버전을 저장한다.

## 경험 API

2026-10-23 구현. 모든 요청은 세션의 회원 ID로 범위를 제한하며, 타인 자료와 삭제된 자료는 모두 `404 EXPERIENCE_NOT_FOUND`다. 쓰기는 위 CSRF 규칙을 적용한다.

| 메서드·경로 | 동작 |
| --- | --- |
| `GET /experiences` | 본인의 삭제되지 않은 경험 목록, 수정일 내림차순 |
| `GET /experiences/{id}` | 경험 한 건과 사용 기술 조회 |
| `POST /experiences` | 경험 등록. 동일 ID·동일 초기 내용의 재전송은 기존 결과 반환 |
| `PATCH /experiences/{id}` | 전체 편집 필드 갱신. 요청 revision과 현재 값이 같을 때만 수정 |
| `DELETE /experiences/{id}?revision=0` | revision 확인 후 소프트 삭제 |

등록·수정 요청 예:

```json
{
  "id": "39c8ac6e-0629-4cd4-ae22-3c0090e3c661",
  "title": "팀 프로젝트 배포 개선",
  "content": "직접 수행한 작업과 결과를 원문 그대로 작성합니다.",
  "startYm": "2026-01-01",
  "endYm": "2026-02-01",
  "role": "백엔드",
  "action": "배포 절차 자동화",
  "result": "반복 작업 감소",
  "skills": ["Java", "Docker"],
  "revision": 0
}
```

- UUID는 클라이언트가 최초 저장 시 만들고 실패 후 재시도에도 유지한다. 등록 revision은 0이다. ID는 소유권 근거가 아니다.
- 제목 1~300자, 본문 1~50,000자이며 공백만 입력할 수 없다. 원문·줄바꿈은 변경하지 않는다. 역할·행동·결과는 각각 10,000자 이내, 기술은 최대 30개·각 100자 이내다. 길이는 Java/JS 문자열 길이를 기준으로 한다.
- 기간은 선택이며 시작일·종료일을 ISO 날짜(YYYY-MM-DD)로 전송한다. 기존 필드명 startYm·endYm은 유지하며, 종료일은 시작일보다 빠를 수 없다.
- 서버는 `source=MANUAL`과 생성·수정 시각을 설정한다. 본문·사용 기술은 한 트랜잭션으로 저장한다.
- 등록·수정 성공은 `200`, 요청 필드에 `createdAt`, `updatedAt`(UTC ISO-8601)을 더해 반환한다. 수정 성공 시 revision이 1 증가한다. 삭제 성공은 `204`다.
- 오래된 수정·삭제는 `409 EXPERIENCE_REVISION_CONFLICT`. 클라이언트는 입력을 유지하고 최신 내용 비교 후 사용자의 선택으로 재시도한다. 제약 충돌은 `409 EXPERIENCE_CONFLICT`, 필드 검증은 `400 INVALID_REQUEST`다.
- `V2__create_experience_tables.sql`은 V1만 적용된 DB에 경험·기술·출처 FK용 첨부 메타데이터 테이블을 생성한다. 설계 SQL을 수동 적용한 DB에는 그대로 실행하지 말고 현재 스키마·이력을 먼저 대조한다.

## 실제 지원 양식 관찰 저장 (S15P31B103-158)

공개 실제 지원 양식의 관찰 원본은 `application_form_observation`에 추가 저장한다.
`POST /internal/application-form-observations`와 `GET /internal/application-form-observations/{관찰 해시}`는
회원 세션 대신 전용 `FORM_OBSERVATION_TOKEN`으로 인증하며 브라우저 Origin 요청은 거부한다.
미설정은 503, 인증 실패 401, 브라우저 호출 403, 계약/해시 오류 400, 기존 저장 상충 409,
크기 초과 413, 없는 관찰 404다. 성공 응답과 재전송·인용·버전 규칙은
[실제 양식 관찰 계약](application-form-observation.md)을 따른다.

회원 문항 확인/초안 준비 요청은 `POST /api/v1/application-form-checks`, 소유 요청 상태·결과 조회는
`GET /api/v1/application-form-checks/{requestId}`다. 기존 세션·CSRF를 사용하며 Greenhouse 공개
실제 양식을 중앙 작업자로 수집한다. [자동 확인 계약](application-form-check.md)을 따른다.
관찰 저장은 공고/직무/지원 작업 연결·검수·초안 생성 승인이 아니며 기존 자료를 갱신하지 않는다.
