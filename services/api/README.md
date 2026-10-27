# 비즈니스 API

Java 21 + Spring Boot 4.1.1을 사용한다. 자체 이메일·비밀번호와 Google OIDC 회원가입/로그인, MySQL Flyway 마이그레이션이 실행 가능하다.

- 공개 공고·기업·수집 결과·계정·문의와 중앙 개인 자료 CRUD를 담당한다.
- 개인 이력·경험·문서·파일·지원 원장은 세션의 소유자 권한으로 관리한다. 클라이언트의 member_id를 권한으로 신뢰하지 않는다.
- 문서 revision, 비공개 파일 접근·삭제·전체 내보내기/가져오기, 실행 lease·일회 승인·제출 의도를 관리한다.
- 수집기·AI·데스크톱에 DB 자격증명을 배포하지 않는다. DB 쓰기는 API를 통한다.

## 현재 구현

- `/api/v1/favorites`: 세션 계정의 공고 즐겨찾기 등록·해제·조회. 공개 공고 API에서 존재·제목·마감일을 확인하며 동시 재요청을 복합 PK로 제한한다.
- `/api/v1/notifications`: 실제 즐겨찾기 공고의 마감 알림 조회·읽음 저장. 로그인 여부와 관계없이 기본 5분마다 생성하고 마감 시각별 중복을 막는다. Flyway V8/V9와 [계약·오류·설정](../../docs/contracts/favorites-notifications.md), [검증 기록](../../docs/records/experiments/0028-favorites-notifications-verification.md)을 참고한다.

- `/api/v1/experiences`: 계정별 경험 등록·조회·수정·소프트 삭제, 원문·기술 트랜잭션 저장, revision 충돌 검사. 상세 요청·응답은 [경험 API 계약](../../docs/contracts/api.md#경험-api) 참조.
- Flyway `V2__create_experience_tables.sql`: `attachment_file`, `experience`, `experience_skill`. 기존 V1 이후 추가되며 설계 DDL 전체 적용을 뜻하지 않는다.

- `POST /api/v1/auth/signup`: 가입 후 세션 발급
- `POST /api/v1/auth/login`: 비밀번호 확인 후 세션 발급
- `POST /api/v1/auth/google`: Google ID 토큰 검증 후 가입 또는 세션 발급
- `POST /api/v1/auth/google/link`: 로그인 회원에게 Google `sub` 명시적 연결
- `GET /api/v1/auth/connections`: 현재 회원의 외부 로그인 연결 상태
- `GET /api/v1/auth/me`: 현재 로그인 회원 조회
- `POST /api/v1/auth/logout`: 현재 세션 폐기
- `GET /api/v1/auth/csrf`: 변경 요청용 CSRF 토큰 발급
- Flyway `V1__create_auth_tables.sql`: `app_member`, `member_credential`, `member_session`
- Flyway `V3__create_oauth_identity.sql`: `member_oauth_identity`

상세 계약은 [인증 API 계약](../../docs/contracts/api.md), 설계와 보완 항목은 [인증 구현 문서](../../docs/authentication.md)를 따른다.

## 로컬 실행

요구 환경은 Java 21, Maven 3.9+, MySQL 8.0.16+다. 저장소 루트의 `.env.example`을 `.env`로 복사한 뒤 MySQL을 시작하고 환경 변수를 적용한다.

```powershell
cd services/api
mvn spring-boot:run
```

API 기본 주소는 `http://localhost:8080`, 웹 허용 origin은 `http://localhost:3000`이다. Google 로그인을 사용하려면 Google Cloud Console의 웹 OAuth client ID를 `GOOGLE_OAUTH_CLIENT_ID`에 설정하고 같은 값을 웹 빌드에 전달한다. 운영에서는 `AUTH_COOKIE_SECURE=true`, HTTPS, 정확한 `AUTH_ALLOWED_ORIGINS`를 사용한다.

MySQL 연결은 기본적으로 `MYSQL_SSL_MODE=VERIFY_IDENTITY`로 서버 인증서와 호스트명을 검증한다. 인증서가 없는 로컬 개발 MySQL에만 `.env.example`의 `MYSQL_SSL_MODE=DISABLED`를 적용한다. 개발·운영을 같은 호스트에서 제공할 때 `AUTH_SESSION_COOKIE_NAME`과 `AUTH_CSRF_COOKIE_NAME`을 환경마다 다르게 설정한다. 쿠키 이름을 나눠도 포트 사이의 보안 격리는 제공되지 않는다.

## 배포 이미지

```bash
docker build --target test -t jobis-api-test services/api
docker build --target runtime -t jobis-api services/api
```

위 명령은 저장소 루트에서 실행한다. 런타임은 UID/GID `10001:10001`, 내부 포트 `24481`이며 `SERVER_PORT`로 변경할 수 있다. `/actuator/health`가 DB 연결을 포함해 성공해야 컨테이너를 정상으로 판정한다. 이미지 빌드에는 접속 정보가 필요하지 않으며 실제 제공 MySQL 자격증명은 실행 시에만 주입한다. 전체 절차는 [CI/CD 운영 문서](../../docs/cicd/README.md)를 따른다.

## 검증

```powershell
cd services/api
mvn test
```

통합 테스트는 자체 가입·BCrypt 해시·세션 인증·중복 이메일·로그인 성공/실패·로그아웃·CSRF 거부와 Google 신규 가입·동의·이메일 자동 병합 금지·명시적 연결·재로그인을 H2 격리 DB에서 검증한다. Google 공개 키를 이용한 실제 ID 토큰 검증과 제공 MySQL 마이그레이션은 별도 수행한다.

기준은 [시스템 설계서](../../docs/system-design.md), [DB 설계](../../docs/database/README.md), [ADR-0007](../../docs/adr/0007-central-storage-and-pc-execution.md), [ADR-0014](../../docs/adr/0014-local-email-password-authentication.md), [ADR-0047](../../docs/adr/0047-google-oidc-login.md)이다.
