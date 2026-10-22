# 회원가입·로그인 구현

- 구현일: 2026-10-21
- 결정: [ADR-0014](adr/0014-local-email-password-authentication.md)
- API 계약: [비즈니스 API 계약](contracts/api.md)
- 스키마: [중앙 DDL](database/server-schema.sql), [계정 ERD](database/server-erd.md)

## 구현 범위

웹의 `/auth`에서 이메일·비밀번호 회원가입과 로그인을 제공한다. 최상위 `AuthProvider`가 페이지 진입 시 현재 세션을 조회하고 PC 헤더와 모바일 메뉴를 실제 로그인 상태에 맞춰 전환한다. 회원가입은 필수 동의를 확인한 뒤 계정과 자격증명을 만들고 바로 로그인 세션을 발급한다. 로그아웃은 현재 세션을 DB에서 폐기하고 쿠키를 만료시킨다.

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

## 저장 구조

| 테이블 | 저장 내용 | 저장하지 않는 내용 |
| --- | --- | --- |
| `app_member` | 정규화 이메일, 닉네임, 역할, 상태, 필수 동의 시각 | 비밀번호, 채용 사이트 쿠키 |
| `member_credential` | BCrypt 해시, 실패 횟수, 잠금 만료, 비밀번호 변경 시각 | 비밀번호 원문·복호화 키 |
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

Jobis 세션은 자동 지원 대상 사이트의 로그인 세션과 완전히 별개다. Jobis 비밀번호와 세션을 채용 사이트 실행기나 AI 서비스에 전달하지 않는다.

## 설정과 실행

루트 `.env.example`의 MySQL·인증 항목을 개발 환경에 맞게 설정한다. 웹의 `NEXT_PUBLIC_API_BASE_URL`은 정적 빌드 때 공개 번들에 고정되므로 배포할 API 주소로 빌드해야 한다.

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
| Flyway 스키마 | `services/api/src/main/resources/db/migration/V1__create_auth_tables.sql` |
| API 설정 | `services/api/src/main/resources/application.yml` |
| API 통합 테스트 | `services/api/src/test/java/com/jobis/api/auth/AuthIntegrationTest.java` |
| 웹 API·상태 | `apps/web/src/features/auth/api.ts`, `components/AuthProvider.tsx` |
| 웹 화면 | `apps/web/src/features/auth/components/AuthForm.tsx`, `apps/web/src/app/(site)/auth/page.tsx` |

## 검증한 내용

- API 통합 테스트 8개: 가입, BCrypt 저장, 세션으로 `/me` 조회, 중복 이메일 거부, 로그인 실패/성공, 로그아웃 후 세션 거부, 5회 실패 잠금, CSRF 없는 가입 거부, 브라우저와 같은 CSRF 쿠키·헤더 조합, 자격증명 포함 CORS 요청.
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

Google OAuth/OIDC 로그인은 후속 작업으로 추가한다. 이메일만으로 자동 병합하지 말고 제공자 `sub`와 기존 계정의 재인증을 사용하는 별도 계정 연결 설계와 ADR을 작성한다.
