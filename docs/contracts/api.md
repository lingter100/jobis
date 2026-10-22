# 비즈니스 API 계약

기준 주소는 `/api/v1`이다. 현재 구현된 계약은 자체 회원가입·로그인이다. JSON 시각이 추가되는 경우 UTC ISO-8601을 사용한다.

## 공통 인증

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

### `POST /auth/signup`

```json
{
  "email": "user@example.com",
  "password": "safe-password1!",
  "nickname": "잡이스사용자",
  "termsAgreed": true,
  "privacyAgreed": true
}
```

- 이메일: 유효한 형식, 최대 255자. 서버가 공백 제거·소문자 정규화한다.
- 비밀번호: 공백 없이 8~64자, UTF-8 72바이트 이하, 영문·숫자·특수문자 포함.
- 닉네임: 공백 제거 후 2~30자, 중복 불가.
- 이용약관·개인정보 동의는 모두 `true`여야 한다.
- 성공: `200 OK`, 세션 쿠키와 회원 응답.
- 주요 오류: `EMAIL_ALREADY_EXISTS`, `NICKNAME_ALREADY_EXISTS`, `WEAK_PASSWORD`, `VALIDATION_ERROR`.

### `POST /auth/login`

```json
{
  "email": "user@example.com",
  "password": "safe-password1!"
}
```

- 성공: `200 OK`, 기존 세션과 별개인 새 세션 쿠키와 회원 응답.
- 이메일 또는 비밀번호 오류는 모두 `401 INVALID_CREDENTIALS`로 통일한다.
- 연속 실패 5회 이후 잠금 기간에는 `423 ACCOUNT_TEMPORARILY_LOCKED`를 반환한다.
- 정지·탈퇴 계정은 `403 ACCOUNT_UNAVAILABLE`을 반환한다.

### `GET /auth/me`

유효한 세션이 필요하다. 성공 응답은 다음과 같다.

```json
{
  "id": 1,
  "email": "user@example.com",
  "nickname": "잡이스사용자",
  "role": "USER"
}
```

세션이 없거나 만료·폐기되었으면 `401 AUTHENTICATION_REQUIRED`다.

### `POST /auth/logout`

현재 세션을 폐기하고 세션 쿠키를 즉시 만료시킨다. 성공은 본문 없는 `204 No Content`다.

## 공통 오류 예시

```json
{
  "code": "INVALID_CREDENTIALS",
  "message": "이메일 또는 비밀번호가 올바르지 않습니다."
}
```

현재 인증 외 비즈니스 API 계약은 각 담당 기능 구현 전에 이 문서에 추가한다. 클라이언트가 보낸 `memberId`를 권한 근거로 사용하지 않고 인증 세션의 회원 ID를 사용한다.
