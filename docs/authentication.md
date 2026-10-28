# 회원가입·로그인 구현

- 구현일: 2026-10-21
- 결정: [ADR-0014](adr/0014-local-email-password-authentication.md), [ADR-0047](adr/0047-google-oidc-login.md)
- API 계약: [비즈니스 API 계약](contracts/api.md)
- 스키마: [중앙 DDL](database/server-schema.sql), [계정 ERD](database/server-erd.md)

## 구현 범위

웹의 `/auth`에서 이메일·비밀번호와 Google OIDC 회원가입·로그인을 제공한다. 최상위 `AuthProvider`가 페이지 진입 시 현재 세션을 조회하고 PC 헤더와 모바일 메뉴를 실제 로그인 상태에 맞춰 전환한다. 자체 회원가입은 계정과 BCrypt 자격증명을 만들고, Google 회원가입은 ID 토큰 검증·필수 동의 후 외부 식별자를 만든다. 두 방식 모두 같은 Jobis 세션을 발급한다. 로그아웃은 현재 세션을 DB에서 폐기하고 쿠키를 만료시킨다.

API는 Spring Boot 4.1.1, Spring Security, Spring Data JPA, Flyway로 구성했다. 웹은 Next.js 정적 export를 유지하며 Server Actions나 Route Handler 없이 브라우저에서 `services/api`를 호출한다.

```mermaid
sequenceDiagram
    participant W as 정적 웹
    participant A as Spring API
    participant D as MySQL
    W->>A: GET /auth/csrf
    A-->>W: CSRF token
    W->>A: POST /auth/signup 또는 /auth/login
    A->>D: 회원·BCrypt 해시 확인
    A->>D: 세션 토큰 SHA-256 저장
    A-->>W: HttpOnly 세션 쿠키 + 회원 정보
    W->>A: GET /auth/me (쿠키 자동 전송)
    A->>D: 유효 세션·회원 상태 조회
    A-->>W: 현재 회원
```

Google 흐름은 Google Identity Services가 반환한 ID 토큰을 웹이 CSRF 보호된 `POST /auth/google`로 전달하고, API가 Google 공개 키로 서명과 만료·발급자·대상 client ID·검증 이메일을 확인한다. 연결된 `sub`이면 기존 회원으로 세션을 발급한다. 신규 가입은 닉네임과 필수 동의를 요구하며, 같은 이메일의 자체 계정과는 자동 병합하지 않는다. 기존 회원은 자체 로그인 후 현재 비밀번호를 다시 확인하고 `POST /auth/google/link`로 명시적으로 연결한다.

## 저장 구조

| 테이블 | 저장 내용 | 저장하지 않는 내용 |
| --- | --- | --- |
| `app_member` | 정규화 이메일, 닉네임, 역할, 상태, 필수 동의 시각 | 비밀번호, 채용 사이트 쿠키 |
| `member_credential` | BCrypt 해시, 실패 횟수, 잠금 만료, 비밀번호 변경 시각 | 비밀번호 원문·복호화 키 |
| `member_oauth_identity` | 제공자, Google `sub`, 최근 검증 이메일, 연결·최근 로그인 시각 | Google access token·client secret·비밀번호 |
| `member_session` | 세션 토큰 SHA-256, 브라우저 표시값, 만료·폐기 시각 | 세션 토큰 원문 |

회원 테이블명은 지원 범위에 포함된 MySQL 8.0.17~8.0.18에서 `MEMBER`가 예약어였던 점을 고려해 `app_member`로 정의했다.

이메일과 닉네임은 DB 고유 제약으로 동시 가입 중복도 막는다. 자격증명을 회원과 1:1로 분리해 일반 회원 조회에서 비밀번호 해시를 다루지 않도록 했다. 로그인 세션은 회원과 1:N이라 여러 브라우저 로그인을 독립적으로 폐기할 수 있다.

## 보안 방법

- 비밀번호는 BCrypt cost 12로 해시한다. 영문·숫자·특수문자를 포함한 8~64자, 공백 없음, BCrypt 입력 한계를 고려해 UTF-8 72바이트 이하를 요구한다.
- 없는 이메일에도 더미 BCrypt 검증을 수행하고 잘못된 이메일·비밀번호에 같은 오류를 반환한다.
- 한 계정에서 연속 5회 실패하면 15분 잠근다. 성공 시 실패 횟수와 잠금을 초기화한다.
- 세션 토큰은 `SecureRandom`으로 256비트를 생성한다. 쿠키는 HttpOnly·SameSite이고 운영 HTTPS에서는 Secure를 켠다.
- 서버 DB에는 세션 원문 대신 SHA-256 해시만 보관한다. 만료·폐기·정지·탈퇴 상태를 요청마다 확인한다.
- 브라우저 상태 변경 요청은 쿠키 기반 CSRF 토큰과 요청 헤더가 일치해야 한다.
- CORS는 설정한 웹 origin만 자격증명 포함 요청을 허용한다.
- Google ID 토큰의 서명·만료·발급자·대상 client ID·`sub`·`email_verified`를 서버에서 확인한다. 외부 계정 식별에는 이메일이 아니라 `sub`를 사용한다.
- 같은 이메일만으로 자체 계정과 Google 계정을 자동 병합하지 않는다. 기존 Jobis 세션과 Google 본인 확인을 모두 통과한 명시적 연결만 허용한다.

Jobis 세션은 자동 지원 대상 사이트의 로그인 세션과 완전히 별개다. Jobis 비밀번호와 세션을 채용 사이트 실행기나 AI 서비스에 전달하지 않는다.

## 관리자 계정과 로그인

[ADR-0072](adr/0072-admin-account-and-area.md)에 따라 관리자 계정은 일반 회원과 분리한다. 아래는 확정한 규칙이며 구현은 관리자·고객지원 에픽(S15P31B103-181)에서 진행한다.

- 관리자 계정은 기존 관리자가 관리자 화면에서 발급한다. 일반 회원을 관리자로 승격하지 않는다.
- 발급할 때 서버가 초기 비밀번호를 만들어 발급한 관리자 화면에 한 번만 보여 준다. `member_credential.password_change_required`가 `TRUE`인 동안에는 비밀번호 변경 외의 API를 거부하고, 첫 로그인 때 비밀번호를 바꾸게 한다.
- 관리자는 별도 화면 `/admin/login`과 관리자 로그인 API로 로그인한다. 관리자 로그인은 ADMIN 계정만 받고, 일반 로그인과 Google 로그인·연결은 ADMIN 계정을 거부한다. 세션 쿠키·CSRF·잠금 규칙은 일반 로그인과 같다.
- 관리자 API(`/api/v1/admin/**`)는 서버에서 매 요청 ADMIN 역할을 검사한다. 관리자 화면을 숨기는 것만으로 권한을 대신하지 않는다.
- 권한 회수는 해당 관리자 계정의 이용 중지로 한다. 관리자는 자기 계정을 중지할 수 없다.
- 첫 관리자는 관리자가 한 명도 없을 때만 API 시작 시 환경변수의 이메일·초기 비밀번호로 만든다. 값은 비밀 정보로 다루고 저장소에 커밋하지 않는다. 첫 로그인 비밀번호 변경 규칙도 같다.
- 관리자 계정 발급·이용 중지·첫 관리자 생성은 감사 로그(`ADMIN_ACCOUNT_CREATE`·`ROLE_REVOKE`·`ADMIN_BOOTSTRAP`)에 남긴다.

## 설정과 실행

루트 `.env.example`의 MySQL·인증 항목을 개발 환경에 맞게 설정한다. Google Cloud Console에서 웹 애플리케이션 OAuth client ID를 만들고 승인된 JavaScript origin에 실제 웹 origin을 등록한다. 로컬 시험에는 `http://localhost`와 `http://localhost:3000`을 등록한다. 브라우저 콜백으로 ID 토큰을 받으므로 승인된 리디렉션 URI와 client secret은 사용하지 않는다. API의 `GOOGLE_OAUTH_CLIENT_ID`와 웹의 `NEXT_PUBLIC_GOOGLE_CLIENT_ID`에는 같은 값을 넣는다. 웹의 공개 설정은 정적 빌드 때 번들에 고정되므로 값을 바꾼 뒤 웹 개발 서버를 다시 시작하고, 배포 시에도 대상 환경 값으로 새로 빌드해야 한다.

```powershell
# MySQL 준비 후 API
cd services/api
mvn spring-boot:run

# 별도 터미널에서 웹
cd apps/web
npm.cmd run dev
```

로컬 기본값은 웹 `http://localhost:3000`, API `http://localhost:8080`이다. 운영은 반드시 HTTPS를 적용하고 `AUTH_COOKIE_SECURE=true`, 정확한 `AUTH_ALLOWED_ORIGINS`, 운영 API 주소로 교체한다.

## 구현 파일

| 영역 | 주요 파일 |
| --- | --- |
| API 보안·인증 | `services/api/src/main/java/com/jobis/api/auth/` |
| Flyway 스키마 | `services/api/src/main/resources/db/migration/V1__create_auth_tables.sql`, `V2__create_experience_tables.sql`, `V3__create_oauth_identity.sql` |
| API 설정 | `services/api/src/main/resources/application.yml` |
| API 통합 테스트 | `services/api/src/test/java/com/jobis/api/auth/AuthIntegrationTest.java` |
| 웹 API·상태 | `apps/web/src/features/auth/api.ts`, `components/AuthProvider.tsx` |
| 웹 화면 | `apps/web/src/features/auth/components/AuthForm.tsx`, `apps/web/src/app/(site)/auth/page.tsx` |

## 검증한 내용

- API 통합 테스트: 자체 가입, BCrypt 저장, 세션 조회, 중복 이메일 거부, 로그인 실패/성공, 로그아웃, 잠금, CSRF·CORS와 Google 신규 가입, 필수 동의, 이메일 자동 병합 금지, 명시적 연결, Google 재로그인.
- 웹: ESLint, TypeScript와 정적 export 빌드, `/auth` 정적 경로 생성.
- DB 문서: 중앙 DDL·ERD 구조 검사와 SQLite 회귀 테스트 12개. 현재 개발 PC에는 Docker/MySQL 실행 환경이 없어 실제 MySQL에 Flyway를 적용하는 검증은 수행하지 않았다.

## 보완이 필요한 점

외부 사용자에게 공개하기 전 아래 항목이 필요하다.

1. 이메일 소유 확인과 비밀번호 재설정 메일의 발송 수단, 일회 토큰, 만료·요청 제한을 구현한다.
2. 계정 기준 잠금에 더해 IP·기기 기반 속도 제한과 보안 이벤트 모니터링을 적용한다. 분산 서버에서는 중앙 저장소 기반 제한이 필요하다.
3. 이용약관·개인정보처리방침의 실제 문구와 버전을 확정하고 동의 버전·철회/탈퇴 처리를 보존한다.
4. 전체 기기 세션 조회·개별/전체 로그아웃, 만료 세션 정리 작업, 비밀번호 변경 시 기존 세션 폐기 정책을 구현한다.
5. 관리자 정지·해제, 회원 탈퇴, 데이터 내보내기·삭제와 실행권/미사용 승인 폐기를 연결한다.
6. 정적 페이지 자체는 로그인 없이 열 수 있으므로 개인 기능 API 연결 시 서버 권한 검사를 적용하고, 화면에도 인증 가드를 추가한다. 클라이언트 가드는 보안 경계가 아니다.
7. 실제 제공 MySQL 버전에서 Flyway 적용·롤백/백업·대소문자·동시 가입·잠금 경쟁을 통합 검증한다.
8. 운영 도메인 구조에 맞춰 CORS, 쿠키 Domain/SameSite/Secure, TLS 종료 프록시 설정을 검증한다.
9. Google Cloud Console의 개발·운영 origin, 실제 Google ID 토큰의 공개 키 검증, 키 교체와 Google 장애 시 자체 로그인 유지 여부를 통합 검증한다.
10. Google 연결 해제·교체, Google 전용 회원의 비밀번호 추가, 계정 복구와 보안 알림 정책을 구현한다.
