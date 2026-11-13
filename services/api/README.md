# 비즈니스 API

Java 21 + Spring Boot 4.1.1을 사용한다. 자체 이메일·비밀번호와 Google OIDC 회원가입/로그인, MySQL Flyway 마이그레이션이 실행 가능하다.

- 공개 공고·기업·수집 결과·계정·문의와 중앙 개인 자료 CRUD를 담당한다.
- 개인 이력·경험·문서·파일·지원 원장은 세션의 소유자 권한으로 관리한다. 클라이언트의 member_id를 권한으로 신뢰하지 않는다.
- 문서 revision, 비공개 파일 접근·삭제·전체 내보내기/가져오기, 실행 lease·일회 승인·제출 의도를 관리한다.
- 수집기·AI·데스크톱에 DB 자격증명을 배포하지 않는다. DB 쓰기는 API를 통한다.

## 현재 구현

### 이력 첨부자료 (S15P31B103-211)

`/api/v1/career-materials`는 자격증·증명사진·상장·포트폴리오의 등록·목록·메타데이터 수정·파일 교체·버전 조회·다운로드·휴지통 복원을 제공한다. 소유자는 로그인 세션에서 결정하며 변경 요청은 CSRF와 revision을 확인한다. Flyway V11이 `career_material`과 `career_material_file`을 추가하고 기존 `attachment_file`에 불변 파일 정보를 저장한다.

- 파일은 PDF/JPEG/PNG, 최대 10MiB. 증명사진은 JPEG/PNG만 허용한다. PDF는 PDFBox 3.0.8로 파싱하며 암호화·자동 실행·내부 첨부가 없고 1~500페이지여야 한다. 이미지는 확장자·실제 형식과 디코딩을 확인하며 최대 2,500만 화소로 제한한다. AI 자동 읽기 페이지 제한과는 다른 업로드 검증이다.
- 기본 회원별 보관 한도는 512MiB이며 휴지통·이전 버전도 포함한다. 자료는 휴지통 포함 200개, 자료별 파일 버전은 100개까지 보관한다. 같은 등록 UUID와 같은 메타데이터·파일의 재전송, 같은 교체 파일 UUID·원본의 재전송은 중복 파일을 만들지 않는다.
- `CAREER_STORAGE_ROOT`(로컬 기본 `./data/career`) 아래 `<회원ID>/<무작위UUID>.bin`에 AES-256-GCM 암호문을 저장한다. 형식은 `JOBISCM1` 8바이트 + nonce 12바이트 + 암호문/16바이트 태그이며 헤더를 AAD로 사용한다. `.staging`도 암호문만 사용한다. DB 경로는 상대 키이고 해시·크기는 **복호화한 원본** 기준이다.
- `CAREER_STORAGE_ENCRYPTION_KEY`는 별도 보호하는 32바이트 Base64 서버 비밀이다. 키가 없거나 유효하지 않으면 파일 동작은 503으로 실패하며 평문 저장으로 전환하지 않는다. 키 손실 시 복구할 수 없다. 배포 재시작 때 새 키를 생성하지 않고 파일 백업과 분리해 보호한다.
- 파일 응답은 계정 확인 뒤 인증 태그·원본 해시를 전부 검증한 후 전송한다. 공개 정적 파일 경로가 없고 `private, no-store`·`nosniff`·sandbox CSP를 설정한다. 파일 처리는 동시에 두 건으로 제한하고 초과 요청은 429로 재시도한다. 저장·DB 실패 시 새 파일만 정리하고 기존 버전은 유지한다.
- 삭제하면 파일 접근을 차단하고 7일 동안 메타데이터와 복원 버튼만 제공한다. `CAREER_PURGE_ENABLED=true`일 때 `CAREER_PURGE_DELAY_MS`(기본 1시간)마다 만료 자료를 20개씩 정리한다. 실제 DB 외래 키를 조사해 경험·지원 등 다른 자료가 참조한 파일은 보존한다. 참조 없는 원본을 먼저 DB에서 PURGED 처리하고 암호문을 지우며 중간 실패는 다음 실행에서 재시도한다. 삭제된 자료의 표시 정보는 비우고 식별용 tombstone만 유지한다.
- 추가 환경 변수: `CAREER_MEMBER_QUOTA_BYTES`(기본 536870912). 업로드 프록시는 11MiB 요청 한도와 요청 버퍼링 비활성화를 맞추고 파일·DB 백업을 같은 쓰기 정지 구간에서 확보한다. 백업 복원 때 암호화 키·원본 해시·파일 참조를 함께 검증한다.

테스트는 테스트 전용 키·합성 파일·임시 저장 디렉터리를 사용한다. 운영·개발 비밀이나 실제 개인 파일을 테스트 fixture로 넣지 않는다.

- `/api/v1/favorites`: 세션 계정의 공고 즐겨찾기 등록·해제·조회. 공개 공고 API에서 존재·제목·마감일을 확인하며 동시 재요청을 복합 PK로 제한한다.
- `/api/v1/notifications`: 실제 즐겨찾기 공고의 마감 알림 조회·읽음 저장. 로그인 여부와 관계없이 기본 5분마다 생성하고 마감 시각별 중복을 막는다. Flyway V8/V9와 [계약·오류·설정](../../docs/contracts/favorites-notifications.md), [검증 기록](../../docs/records/experiments/0028-favorites-notifications-verification.md)을 참고한다.

- `/api/v1/experiences`: 계정별 경험 등록·조회·수정·소프트 삭제, 원문·기술 트랜잭션 저장, revision 충돌 검사. 상세 요청·응답은 [경험 API 계약](../../docs/contracts/api.md#경험-api) 참조.
- Flyway `V2__create_experience_tables.sql`: `attachment_file`, `experience`, `experience_skill`. 기존 V1 이후 추가되며 설계 DDL 전체 적용을 뜻하지 않는다.

- `POST /api/v1/auth/signup/email-verification/request`, `/confirm`: 회원 생성 전 SMTP 일회 링크 발송·확인
- `POST /api/v1/auth/signup`: 인증 링크 토큰과 가입 이메일이 일치할 때 회원 생성·세션 발급
- `POST /api/v1/auth/login`: 비밀번호 확인 후 세션 발급
- `POST /api/v1/auth/google`: Google ID 토큰 검증 후 가입 또는 세션 발급
- `POST /api/v1/auth/google/link`: 로그인 회원에게 Google `sub` 명시적 연결
- `GET /api/v1/auth/connections`: 현재 회원의 외부 로그인 연결 상태
- `GET /api/v1/auth/me`: 현재 로그인 회원 조회
- `POST /api/v1/auth/logout`: 현재 세션 폐기
- `GET /api/v1/auth/csrf`: 변경 요청용 CSRF 토큰 발급
- `GET /api/v1/account`, `PATCH /api/v1/account`: 현재 계정 조회·닉네임 변경
- `POST /api/v1/account/email-verification`, `/email-verification/confirm`: SMTP 발송, 서버 기준 재발송 시각과 완료·만료·잘못됨·사용 완료를 구분하는 해시 일회 토큰으로 자체 이메일 확인
- `POST /api/v1/account/password`: 현재 비밀번호 재확인·변경 후 모든 Jobis 세션 폐기
- `POST /api/v1/account/withdrawal`: 자체 비밀번호 또는 동일 Google `sub` 재인증 후 중앙 개인 자료 삭제·회원 비식별화
- Flyway `V1__create_auth_tables.sql`: `app_member`, `member_credential`, `member_session`
- Flyway `V3__create_oauth_identity.sql`: `member_oauth_identity`
- Flyway `V14__create_account_security.sql`: 이메일 인증 시각·일회 인증 토큰·탈퇴 파일 삭제 재시도 대기열
- Flyway `V20__create_signup_email_verification.sql`: 회원가입 전 이메일 소유 확인 일회 토큰

상세 계약은 [인증 API 계약](../../docs/contracts/api.md), 설계와 보완 항목은 [인증 구현 문서](../../docs/authentication.md)를 따른다.

### 개인정보 컬럼 암호화 (S15P31B103-319)

- 회원 이름·휴대폰 번호, 관리자 실명·업무 연락처, 문의 답변 이메일, 지원용 이력은 DB에 AES-256-GCM 암호문으로 저장한다. 아이디 찾기는 휴대폰 번호의 HMAC-SHA256 검색용 해시로 조회한다([ADR-0163](../../docs/adr/0163-pii-column-encryption.md)).
- `PII_ENCRYPTION_KEY`·`PII_HASH_KEY`는 서로 다른 32바이트 난수의 Base64 서버 비밀이다. 없거나 형식이 틀리면 API가 시작하지 않는다. 로컬 실행도 `.env`에 두 값을 넣어야 한다(만드는 명령은 `.env.example`). 개발·운영 서버는 같은 값을 쓰고, 잃으면 복구할 수 없다.
- 키 교체는 새 키를 위 두 변수에, 옛 키를 `PII_ENCRYPTION_KEY_PREVIOUS`·`PII_HASH_KEY_PREVIOUS`에 넣고 재배포한다. API가 시작하며 다시 암호화하고, 다음 배포에서 이전 키를 뺀다. 절차와 되돌리기 어려운 점은 [인증 구현 문서](../../docs/authentication.md)의 "개인정보 컬럼 암호화"를 따른다.
- 기존 평문은 V53(SQL)·V54(Java 마이그레이션)·V55(SQL)가 한 번의 배포에서 변환하고 평문 컬럼을 지운다. V55 적용 뒤에는 이전 이미지로 되돌릴 수 없다.

### 본문·첨부 암호화와 로그인 보호 (S15P31B103-362)

- 문의 내용·대화 글·첨부 이미지, 자소서 문항·답변, 경험의 내용·역할·행동·결과도 같은 키와 형식으로 암호화한다([ADR-0165](../../docs/adr/0165-pii-encryption-content-scope.md)). 새 환경 변수는 없다. 제목·기간·파일 이름은 평문이다.
- 이 표를 SQL로 직접 읽고 쓰는 코드는 `PersonalDataCipher`(글자는 `encrypt`/`decrypt`, 파일은 `encryptBytes`/`decryptBytes`)를 거친다. 평문을 넣으면 DB의 CHECK가 거절한다. 테스트에서 표에 직접 넣을 때도 `cipher.encrypt(...)`한 값을 넣는다.
- 기존 글은 V56(SQL)·V57(Java 마이그레이션)·V58(SQL)이 한 번의 배포에서 변환하고 평문 컬럼을 지운다. 되돌리려면 반대 방향 마이그레이션을 새로 만들어야 하고 키가 있어야 한다.
- 로그인 실패는 원인과 관계없이 같은 `401 INVALID_CREDENTIALS`를 주고, 한 접속 주소에서 15분 동안 실패 20회면 `429 LOGIN_RATE_LIMITED`다(`AUTH_LOGIN_IP_MAX_FAILURES`, `AUTH_LOGIN_IP_FAILURE_WINDOW`, 기본값이 있어 설정하지 않아도 된다). 회원가입 인증 메일 요청은 가입된 이메일에도 같은 응답을 준다([ADR-0164](../../docs/adr/0164-login-failure-response-and-ip-limit.md)).
- 테스트 설정은 접속 주소 한도를 1000으로 둔다. 모든 테스트가 같은 주소로 로그인하기 때문이다.

## 로컬 실행

요구 환경은 Java 21, Maven 3.9+, MySQL 8.0.16+다. 저장소 루트의 `.env.example`을 `.env`로 복사한 뒤 MySQL을 시작하고 환경 변수를 적용한다.

```powershell
cd services/api
mvn spring-boot:run
```

API 기본 주소는 `http://localhost:8080`, 웹 허용 origin은 `http://localhost:3000`이다. Google 로그인을 사용하려면 Google Cloud Console의 웹 OAuth client ID를 `GOOGLE_OAUTH_CLIENT_ID`에 설정하고 같은 값을 웹 빌드에 전달한다. 자체 회원가입은 `SIGNUP_EMAIL_VERIFICATION_REQUIRED=true`가 기본이며 `EMAIL_VERIFICATION_ENABLED=true`, 발신 주소와 SMTP 설정이 없으면 인증 메일을 보낼 수 없어 가입도 완료할 수 없다. 비밀번호 재설정은 `PASSWORD_RESET_ENABLED=true`와 발신 주소를 설정한다. SMTP host/port/계정/TLS 비밀값은 서버 환경에만 두고 웹 빌드나 Git에 넣지 않는다. 운영에서는 `AUTH_COOKIE_SECURE=true`, HTTPS, 정확한 `AUTH_ALLOWED_ORIGINS`를 사용한다.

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

통합 테스트는 자체 가입 전 이메일 인증 필수·이메일 일치·만료·재사용·요청 제한, BCrypt 해시·세션 인증·중복 이메일·로그인 성공/실패·로그아웃·CSRF 거부, Google 신규 가입·동의·이메일 자동 병합 금지·명시적 연결·재로그인, 기존 계정 이메일 일회 인증·비밀번호 변경 후 전 세션 폐기·자체/Google 전용 계정 탈퇴를 H2 격리 DB에서 검증한다. 실제 SMTP 수신, Google 공개 키 ID 토큰과 제공 MySQL Flyway V14·V20 적용은 별도 수행한다.

기준은 [시스템 설계서](../../docs/system-design.md), [DB 설계](../../docs/database/README.md), [ADR-0007](../../docs/adr/0007-central-storage-and-pc-execution.md), [ADR-0014](../../docs/adr/0014-local-email-password-authentication.md), [ADR-0047](../../docs/adr/0047-google-oidc-login.md), [ADR-0071](../../docs/adr/0071-account-security-and-withdrawal.md)이다.
