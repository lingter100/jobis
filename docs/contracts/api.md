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
