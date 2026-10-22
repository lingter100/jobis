# 비즈니스 API

Java 21 + Spring Boot 4.1.1을 사용한다. 자체 이메일·비밀번호 회원가입/로그인과 MySQL Flyway 마이그레이션이 실행 가능하다.

- 공개 공고·기업·수집 결과·계정·문의와 중앙 개인 자료 CRUD를 담당한다.
- 개인 이력·경험·문서·파일·지원 원장은 세션의 소유자 권한으로 관리한다. 클라이언트의 member_id를 권한으로 신뢰하지 않는다.
- 문서 revision, 비공개 파일 접근·삭제·전체 내보내기/가져오기, 실행 lease·일회 승인·제출 의도를 관리한다.
- 수집기·AI·데스크톱에 DB 자격증명을 배포하지 않는다. DB 쓰기는 API를 통한다.

## 현재 구현

- `POST /api/v1/auth/signup`: 가입 후 세션 발급
- `POST /api/v1/auth/login`: 비밀번호 확인 후 세션 발급
- `GET /api/v1/auth/me`: 현재 로그인 회원 조회
- `POST /api/v1/auth/logout`: 현재 세션 폐기
- `GET /api/v1/auth/csrf`: 변경 요청용 CSRF 토큰 발급
- Flyway `V1__create_auth_tables.sql`: `app_member`, `member_credential`, `member_session`

상세 계약은 [인증 API 계약](../../docs/contracts/api.md), 설계와 보완 항목은 [인증 구현 문서](../../docs/authentication.md)를 따른다.

## 로컬 실행

요구 환경은 Java 21, Maven 3.9+, MySQL 8.0.16+다. 저장소 루트의 `.env.example`을 `.env`로 복사한 뒤 MySQL을 시작하고 환경 변수를 적용한다.

```powershell
cd services/api
mvn spring-boot:run
```

API 기본 주소는 `http://localhost:8080`, 웹 허용 origin은 `http://localhost:3000`이다. 운영에서는 `AUTH_COOKIE_SECURE=true`, HTTPS, 정확한 `AUTH_ALLOWED_ORIGINS`를 사용한다.

## 검증

```powershell
cd services/api
mvn test
```

통합 테스트는 가입·BCrypt 해시·세션 인증·중복 이메일·로그인 성공/실패·로그아웃·CSRF 거부를 H2 격리 DB에서 검증한다. 실제 제공 MySQL과의 마이그레이션 검증은 별도 수행한다.

기준은 [시스템 설계서](../../docs/system-design.md), [DB 설계](../../docs/database/README.md), [ADR-0007](../../docs/adr/0007-central-storage-and-pc-execution.md), [ADR-0014](../../docs/adr/0014-local-email-password-authentication.md)이다.
