# 회원가입·로그인·계정 보안 구현

- 구현일: 2026-10-21, 계정 보안 후속 구현 2026-10-28, 비밀번호 재설정 2026-10-30, 가입 전 이메일 인증 2026-11-02, 아이디 찾기 2026-11-05, 개인정보 컬럼 암호화 2026-11-12
- 결정: [ADR-0014](adr/0014-local-email-password-authentication.md), [ADR-0047](adr/0047-google-oidc-login.md), [ADR-0071](adr/0071-account-security-and-withdrawal.md), [ADR-0085](adr/0085-signup-email-verification.md), [ADR-0089](adr/0089-member-identity-and-find-email.md), [ADR-0168](adr/0168-desktop-google-oauth-system-browser.md)
- API 계약: [비즈니스 API 계약](contracts/api.md)
- 스키마: [중앙 DDL](database/server-schema.sql), [계정 ERD](database/server-erd.md)

## 구현 범위

웹의 `/auth`는 자체 이메일·비밀번호와 Google OIDC 가입·로그인을 제공한다. 자체 가입은 SMTP 일회 링크로 이메일 소유를 확인한 뒤 같은 이메일과 인증 토큰을 제출해야 회원·자격증명·세션을 만든다. 두 방식은 동일한 Jobis 세션을 발급하며, 로그아웃은 현재 세션을 DB에서 폐기하고 쿠키를 만료시킨다. Google 계정은 검증된 `sub`로 식별하고 같은 이메일만으로 자체 계정과 자동 병합하지 않는다.

웹은 Google Identity Services 팝업과 웹 OAuth client를 사용한다. PC 앱은 별도 데스크톱 OAuth client로 시스템 브라우저·loopback·인가 코드·PKCE를 사용하며, ID 토큰만 앱 메모리의 제한된 IPC로 받아 같은 Google 인증 API에 전달한다. 설정과 실제 확인 절차는 [PC 앱 Google 로그인 설정](cicd/desktop-google-oauth.md)을 따른다.

자체 가입 화면은 두 단계다. 첫 단계는 이메일과 필수 약관 동의만 받아 인증 메일을 요청하고, 메일의 링크를 열면 둘째 단계에서 닉네임·이름·휴대폰 번호·비밀번호를 받아 가입한다. 인증 요청 응답이 `verificationRequired: false`이면(가입 전 인증이 필수가 아닌 설정) 메일 없이 바로 둘째 단계로 간다. 약관에 동의한 시각은 그 브라우저에 한 시간 동안 남겨, 같은 브라우저에서 링크를 열면 다시 묻지 않고 다른 기기에서 열면 둘째 단계에서 다시 받는다. 이메일은 브라우저에 남기지 않는다. 가입 API는 지금처럼 두 동의가 모두 참이어야 받는다.

웹은 CSRF 토큰이 거부되면(`403 ACCESS_DENIED`) 토큰을 새로 받아 한 번만 다시 보낸다. CSRF 쿠키가 없는 요청마다 서버가 새 토큰을 내려 주므로, 쿠키 없는 브라우저에서 화면을 열며 동시에 나간 요청 뒤에는 방금 받은 토큰과 남은 쿠키가 어긋날 수 있다([TS-0104](records/troubleshooting/0104-signup-link-csrf-token-mismatch.md)).

`/account`는 인증된 세션의 회원 ID로 이메일·닉네임·이메일 인증 상태·로그인 방식을 조회하고 닉네임을 변경한다. 자체 가입 회원은 인증 메일 요청과 일회 링크 확인으로 현재 이메일을 인증한다. Google 로그인·연결 때 검증 이메일이 Jobis 이메일과 같으면 인증 상태도 기록한다.

자체 비밀번호 계정은 현재 비밀번호를 다시 확인한 뒤 새 비밀번호로 변경한다. 변경 성공 시 현재 브라우저를 포함한 모든 Jobis 세션을 폐기한다. 탈퇴는 확인 문구와 현재 비밀번호 또는 연결된 Google 계정의 새 ID 토큰 재인증을 요구한다.

로그인 화면의 비밀번호 찾기는 계정 존재 여부와 무관하게 같은 안내를 반환한다. 로컬 자격증명이 있는 활성 계정에만 일회 재설정 링크를 메일로 보내며, 완료 시 새 비밀번호를 저장하고 모든 기존 Jobis 세션을 폐기한다.

가입할 때 이름·휴대폰 번호를 함께 받는다(화면 필수, API 선택, 번호 인증 없음). 로그인 화면의 아이디 찾기(`/auth/find-email`)는 이름·번호가 같은 계정의 가린 이메일과 로그인 방법만 보여 준다. 기존 회원은 내 계정에서 이름·번호를 등록·수정한다. 탈퇴하면 이름·번호를 비운다([ADR-0089](adr/0089-member-identity-and-find-email.md)).

API는 Spring Boot 4.1.1, Spring Security, Spring Data JPA, Flyway로 구성한다. 웹은 Next.js 정적 export를 유지하며 브라우저에서 `services/api`를 호출한다.

## 저장 구조

| 테이블 | 저장 내용 | 저장하지 않는 내용 |
| --- | --- | --- |
| `app_member` | 정규화 이메일, 닉네임, 이름·휴대폰 번호의 암호문과 휴대폰 번호 검색용 해시(미인증·선택), 역할, 상태, 동의 시각, 이메일 인증 시각 | 비밀번호, 채용 사이트 쿠키, 이름·휴대폰 번호 평문, 암호화 키 |
| `member_credential` | BCrypt 해시, 실패 횟수, 잠금 만료, 비밀번호 변경 시각 | 비밀번호 원문·복호화 키 |
| `member_oauth_identity` | 제공자, Google `sub`, 최근 검증 이메일, 연결·최근 로그인 시각 | Google access token·client secret |
| `member_session` | 세션 토큰 SHA-256, 브라우저 표시값, 만료·폐기 시각 | 세션 토큰 원문 |
| `signup_email_verification` | 회원가입 전 정규화 이메일, 일회 토큰 SHA-256, 발급·만료·사용 시각 | 일회 토큰 원문·비밀번호·약관 동의 |
| `member_email_verification` | 회원·이메일 스냅샷, 일회 토큰 SHA-256, 만료·사용 시각 | 일회 토큰 원문 |
| `member_password_reset` | 회원, 일회 토큰 SHA-256, 발급·만료·사용 시각 | 일회 토큰 원문·요청 이메일 원문 |
| `account_file_deletion` | 탈퇴 회원의 파일 저장 키, 삭제 시도 횟수·완료 시각 | 파일 원문 |

회원 테이블 이름은 MySQL 일부 버전의 `MEMBER` 예약어 가능성을 고려해 `app_member`로 정의했다. 이메일과 닉네임은 DB 고유 제약으로 동시 가입 중복도 막는다.

## 보안 방법

- 비밀번호는 BCrypt cost 12로 해시한다. 영문·숫자·특수문자를 포함한 8~64자, 공백 없음, UTF-8 72바이트 이하를 요구한다.
- 없는 이메일, 틀린 비밀번호, 잠긴 계정, 비밀번호가 없는 Google 전용 계정에 모두 같은 오류(`401 INVALID_CREDENTIALS`, 같은 문구)를 반환하고, 네 경우 모두 BCrypt 검증을 한 번 실행해 응답 시간 차이를 줄인다. 연속 5회 실패하면 15분 잠그며 그동안은 맞는 비밀번호도 같은 오류로 거절한다. 잠긴 사람은 비밀번호 재설정으로 바로 풀 수 있다([ADR-0164](adr/0164-login-failure-response-and-ip-limit.md)).
- 한 접속 주소(IP)에서 15분 동안 로그인 실패가 20회 쌓이면 그 주소의 로그인을 `429 LOGIN_RATE_LIMITED`로 거절한다(`AUTH_LOGIN_IP_MAX_FAILURES`, `AUTH_LOGIN_IP_FAILURE_WINDOW`). 여러 사람이 한 주소를 쓰는 곳을 고려해 실패만 세고, 회원·관리자 로그인을 함께 센다. 주소는 해시한 값만 서버 메모리에 둔다.
- 회원가입 인증 메일 요청은 이미 가입한 이메일에도 같은 응답을 주고, 그 주소에는 인증 링크 대신 "이미 가입된 계정이 있다"는 안내 메일을 보낸다. 요청 기록과 제한도 똑같이 적용해 응답이나 재요청 대기 시간으로 가입 여부를 알 수 없다.
- 세션은 256비트 불투명 토큰이며 DB에는 SHA-256 해시만 저장한다. 상태 변경 요청에는 쿠키 기반 CSRF 검증을 적용한다.
- 회원가입 이메일 인증 토큰은 메일에만 원문을 보내고 DB에는 SHA-256 해시만 저장한다. 기본 만료는 30분, 재요청 간격은 1분, 이메일별 시간당 5회, IP별 시간당 20회다. 링크 상태 확인은 토큰을 소비하지 않고 최종 가입에서 이메일 일치 확인·토큰 소비·회원 생성을 한 트랜잭션으로 처리한다.
- 기존 회원 이메일 인증 토큰도 메일에만 원문을 보내고 DB에는 SHA-256 해시만 저장한다. 기본 만료는 30분, 재요청 간격은 1분, 회원별 시간당 요청은 5회다. 확인 링크는 메일 보안 스캐너가 자동 소비하지 않도록 화면에서 사용자가 확인 버튼을 눌러야 완료된다.
- SMTP가 비활성화됐거나 발송 설정·전송이 실패하면 `503 EMAIL_DELIVERY_UNAVAILABLE`로 실패하며 인증 요청을 성공으로 표시하지 않는다.
- 회원가입 인증 메일을 보내지 못한 요청은 인증 기록을 지우고 이메일 기준 재요청 간격·시간당 횟수에 넣지 않는다. 발송 장애 중에도 같은 이메일로 바로 다시 요청할 수 있고 오류가 `429`로 바뀌지 않는다. IP 기준 횟수에는 그대로 넣어 장애 중 반복 요청을 막는다.
- 메일 발송 실패 원인은 화면에 알리지 않고 API 로그에만 남긴다(`인증 메일 발송에 실패했습니다. 원인: …`, `비밀번호 재설정 메일 발송에 실패했습니다. 원인: …`). 수신 주소는 가린다. 발송에 필요한 설정이 비어 있으면 API가 시작할 때 환경 변수 이름을 경고로 남긴다.
- 비밀번호 변경은 현재 비밀번호 재인증 후 수행하며 성공 즉시 모든 Jobis 세션을 폐기한다.
- 비밀번호 재설정 요청은 존재하지 않는 이메일·Google 전용 계정·로컬 계정에 같은 `202`와 같은 안내를 반환한다. 로컬 자격증명이 있는 계정에만 메일을 보내고 발송 실패도 계정 존재를 드러내지 않는다. 메일을 보낼 수 없는 설정(`PASSWORD_RESET_ENABLED` 꺼짐, SMTP 서버·발신 주소 없음)이면 계정을 찾기 전에 모든 요청을 `503 EMAIL_DELIVERY_UNAVAILABLE`로 거절해, 오지 않을 메일을 기다리게 하지 않는다.
- 재설정 토큰은 메일에만 원문을 넣고 DB에는 SHA-256 해시를 저장한다. 기본 30분 만료이며 재발급 시 이전 미사용 토큰을 무효화하고 조건부 갱신으로 한 번만 소비한다. 이메일당 시간당 5회, IP당 시간당 20회로 제한한다. 현재 단일 API 프로세스 기준 제한이며 다중 인스턴스 전환 시 공유 제한 저장소가 필요하다.
- 아이디 찾기는 휴대폰 번호를 인증하지 않으므로 가린 이메일만 준다. 일치하는 계정이 없어도 `200`과 빈 목록이며, IP당 시간당 10회·같은 이름·번호 조합 시간당 5회로 제한한다. 관리자·탈퇴 계정은 찾지 않는다.
- 재설정 완료는 가입과 같은 비밀번호 정책을 적용하고 성공 즉시 모든 기존 Jobis 세션을 폐기한다.
- Google 전용 계정 탈퇴는 새 Google ID 토큰의 `sub`가 현재 회원에 연결된 `sub`와 같은지 확인한다.
- 탈퇴 시 인증·세션·개인 이력·첨부 메타데이터·관심 정보·PC 작업을 삭제하고 회원 이메일·닉네임을 식별 불가능한 tombstone으로 바꾼다. 커뮤니티 글·댓글과 신고는 서비스 안전과 다른 회원의 문맥을 위해 비식별 작성자로 보존한다.
- 탈퇴 파일은 DB 트랜잭션에서 먼저 접근 불가능하게 만들고 삭제 대기열에 기록한다. 실제 암호문 삭제가 실패하면 스케줄 작업이 재시도한다.
- 탈퇴로 중앙 PC 기기 자격과 작업을 삭제한다. 실행 중인 PC 앱은 다음 5초 polling에서 `401`을 확인하면 보호 저장소의 기기 자격과 모든 채용 사이트 로그인 상태를 함께 지운다. 오프라인 PC는 다음 실행·연결 때 삭제하므로 중앙 실행권 폐기와 로컬 파일 삭제 완료를 구분한다.
- 기존 운영 백업은 탈퇴 시점에 내용을 고쳐 쓰거나 즉시 폐기하지 않는다. 채용 사이트 세션은 백업 대상이 아니며, DB·파일 백업의 최대 보존 기간과 복원 후 삭제 재적용은 아직 운영 정책·자동화가 확정되지 않았다.

Jobis 세션은 자동 지원 대상 사이트의 로그인 세션과 별개다. Jobis 비밀번호와 세션을 실행기나 AI 서비스에 전달하지 않는다. 탈퇴 API는 중앙 Jobis 데이터와 등록된 PC 실행권을 즉시 정리하지만, 오프라인 PC의 보호 파일과 기존 백업까지 같은 응답 시점에 삭제 완료했다고 간주하지 않는다.

## 개인정보 컬럼 암호화

[ADR-0163](adr/0163-pii-column-encryption.md)와 대상을 넓힌 [ADR-0165](adr/0165-pii-encryption-content-scope.md)에 따라 아래 값은 DB에 평문으로 두지 않는다. 화면과 API 응답은 바뀌지 않는다.

| 표 | 컬럼 | 내용 |
| --- | --- | --- |
| `app_member` | `real_name_enc`, `phone_number_enc`, `phone_number_hash` | 이름·휴대폰 번호 암호문, 휴대폰 번호 검색용 해시 |
| `admin_profile` | `real_name_enc`, `work_phone_enc` | 관리자 실명·업무 연락처 암호문 |
| `inquiry` | `reply_email_enc` | 문의 답변 이메일 암호문 |
| `application_profile` | `rows_enc` | 지원용 이력 전체(JSON) 암호문 |
| `inquiry` | `content_enc` | 문의 내용 암호문 |
| `inquiry_message` | `body_enc` | 문의 대화 글 암호문 |
| `inquiry_attachment` | `content_enc` | 문의 첨부 이미지 암호문 (글자 형식, 원본의 약 1.33배) |
| `cover_letter` | `items_enc` | 자소서 문항·답변 전체(JSON) 암호문 |
| `experience` | `content_enc`, `role_enc`, `action_enc`, `result_enc` | 경험 내용·역할·행동·결과 암호문 |

- 값은 AES-256-GCM으로 잠가 `v1:<키 ID>:<Base64URL(nonce + 암호문 + 태그)>` 형식으로 저장한다. 같은 값도 저장할 때마다 암호문이 달라진다. 키 ID는 키의 SHA-256 앞 8자다.
- 아이디 찾기는 숫자만 남긴 휴대폰 번호의 HMAC-SHA256 해시(`<키 ID>:<해시 64자>`)로 후보를 찾고, 이름은 복호화한 값을 비교한다.
- 엔티티 필드에는 `EncryptedStringConverter`(글자)·`EncryptedBytesConverter`(파일 내용)를 붙여 저장할 때 잠그고 읽을 때 푼다. JDBC로 직접 읽고 쓰는 지원용 이력(`ApplicationProfileService`), 자소서(`CoverLetterService`), 경험(`ExperienceService`)은 저장 직전에 잠그고 읽은 직후에 푼다. 수정하면 그 값 전체를 다시 잠가 덮어쓴다.
- 이 표를 SQL로 직접 다루는 새 코드는 `PersonalDataCipher`를 거쳐야 한다. 제목·기간·기술 태그·파일 이름·문항 수는 목록 표시에 쓰여 평문이다.
- DB의 CHECK 제약이 암호문 컬럼에 `v1:` 형식만 받는다. SQL로 평문을 직접 넣을 수 없다.
- 탈퇴하면 이름·휴대폰 번호의 암호문과 해시를 함께 비운다. 관리자 계정을 해지하면 업무 연락처 암호문을 지운다.
- 암호화하지 않는 것: 로그인 이메일과 인증·가입 요청의 이메일 사본(로그인 조회·중복 검사·관리자 부분 검색에 쓰여 별도 이슈로 다룬다), 감사 로그의 관리자 실명·이메일, 개인정보 조회 기록의 접속 IP, 공개 게시물인 커뮤니티 글.

### 키 설정

| 환경 변수 | 용도 |
| --- | --- |
| `PII_ENCRYPTION_KEY` | 현재 암호화 키 (필수) |
| `PII_HASH_KEY` | 현재 검색용 해시 키 (필수, 암호화 키와 달라야 한다) |
| `PII_ENCRYPTION_KEY_PREVIOUS` | 이전 암호화 키. 키 교체 중에만 넣는다 |
| `PII_HASH_KEY_PREVIOUS` | 이전 해시 키. 키 교체 중에만 넣는다 |

- 값은 32바이트 난수의 Base64다(`openssl rand -base64 32`). 서버 비밀 파일(`/etc/jobis/<환경>.env`)에만 두고 Git·이미지·로그·DB 백업에 넣지 않는다.
- 필수 키가 없거나 형식이 틀리거나 두 키가 같으면 API가 시작하지 않는다. 오류에는 변수 이름만 나온다.
- **개발·운영 서버는 같은 키를 쓴다.** master 배포 때 개발 DB를 운영 DB로 복사하므로([ADR-0018](adr/0018-database-snapshot-promotion.md)) 키가 다르면 운영 API가 값을 읽지 못해 시작에 실패한다. develop 병합 전에 개발 서버, master 병합 전에 운영 서버의 비밀 파일에 키를 넣는다.
- **키를 잃으면 암호화한 값을 복구할 수 없다.** 키는 DB 백업과 다른 곳에 따로 보관한다.
- API는 시작할 때마다 저장된 값을 설정한 키로 읽을 수 있는지 확인한다. 설정에 없는 키로 잠근 값이 남아 있으면 어느 컬럼에 몇 행인지 알리고 시작을 멈춘다.

### 키 교체 절차

1. 새 키 두 개를 만든다.
2. 서버 비밀 파일에서 지금 키를 `PII_ENCRYPTION_KEY_PREVIOUS`·`PII_HASH_KEY_PREVIOUS`로 옮기고, 새 키를 `PII_ENCRYPTION_KEY`·`PII_HASH_KEY`에 넣는다. 개발·운영 서버 모두 같은 값으로 바꾼다.
3. API를 다시 배포한다. 시작하면서 옛 키로 잠근 암호문을 새 키로 다시 잠그고 검색용 해시를 다시 만든다. 로그에 `개인정보 키 교체: 암호문 N건 … 해시 N건`이 남는다. 교체하는 동안에도 옛 값을 읽고 아이디 찾기는 두 해시를 모두 찾는다.
4. 다음 배포에서 `*_PREVIOUS` 두 값을 비운다. 옛 키로 잠근 값이 남아 있으면 시작에 실패하므로 그때는 이전 키를 다시 넣는다.
5. 옛 키는 교체 전에 만든 DB 백업을 복원할 때 필요하다. 그 백업을 폐기할 때까지 따로 보관한다.

### 기존 값 변환과 되돌리기

- V53(SQL)이 암호문 컬럼을 만들고, V54(Flyway Java 마이그레이션 `V54__Encrypt_personal_data`)가 기존 평문을 잠가 옮긴 뒤 행마다 풀어 원래 값과 같은지 확인하고, V55(SQL)가 변환되지 않은 행이 없는지 확인한 다음 평문 컬럼과 `idx_member_phone`을 지운다.
- V55를 적용한 뒤에는 이전 API 이미지가 시작하지 못한다. 되돌리려면 배포 직전 DB 백업을 복원해야 하고 그 사이 변경은 잃는다.
- 본문·첨부(ADR-0165)도 같은 순서다. V56(SQL)이 암호문 컬럼을 만들고, V57(`V57__Encrypt_personal_content`)이 문의·자소서·경험 본문과 문의 첨부를 옮기며 행마다 풀어 원래 값과 같은지 확인하고, V58(SQL)이 평문 컬럼을 지운다. 2026-11-13 로컬 MySQL 8.0에서 평문 문의 1·대화 1·첨부 1·자소서 1·경험 2행을 넣고 V56~V58이 모두 암호문으로 옮기는 것을 확인했다.
- V58을 적용한 뒤 암호화 이전으로 돌아가려면 코드를 되돌리는 것만으로는 안 된다. 평문 컬럼을 다시 만들고 키로 풀어 채운 뒤 암호문 컬럼을 지우는 반대 방향 마이그레이션을 새로 만들어야 하며, 키가 있어야 한다.
- 이 변환 전에 만든 DB 백업에는 평문이 남아 있다.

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

루트 `.env.example`의 MySQL·인증 항목을 개발 환경에 맞게 설정한다. 자체 가입은 `SIGNUP_EMAIL_VERIFICATION_REQUIRED=true`가 기본이며 실제 이메일 인증은 `EMAIL_VERIFICATION_ENABLED=true`, 비밀번호 재설정은 `PASSWORD_RESET_ENABLED=true`와 각 발신 주소를 설정한다. 가입 인증 필수 상태에서 SMTP를 활성화하지 않으면 새 자체 회원가입은 완료할 수 없다. 두 메일 기능이 사용하는 SMTP host·port·계정·TLS 값은 서버 환경에만 둔다. 비밀값은 웹 빌드 변수나 Git에 넣지 않는다.

Google Cloud Console의 웹 OAuth client ID를 `GOOGLE_OAUTH_CLIENT_ID`와 `NEXT_PUBLIC_GOOGLE_CLIENT_ID`에 동일하게 설정한다. `NEXT_PUBLIC_*` 값은 정적 빌드에 고정되므로 변경 뒤 웹을 다시 빌드한다.

```powershell
cd services/api
mvn spring-boot:run

cd apps/web
npm.cmd run dev
```

## 구현 파일

| 영역 | 주요 파일 |
| --- | --- |
| API 보안·인증 | `services/api/src/main/java/com/jobis/api/auth/` |
| Flyway 스키마 | `V1__create_auth_tables.sql`, `V3__create_oauth_identity.sql`, `V14__create_account_security.sql`, `V19__create_password_reset.sql`, `V20__create_signup_email_verification.sql`, `V28__add_member_identity.sql`, `V53__add_personal_data_encryption_columns.sql`, `V54__Encrypt_personal_data.java`, `V55__drop_plain_personal_data_columns.sql` |
| 개인정보 암호화 | `services/api/src/main/java/com/jobis/api/common/privacy/` (`PersonalDataCipher`, `EncryptedStringConverter`, `PersonalDataBackfill`, `PersonalDataRekeyService`, `PersonalDataKeyRotationRunner`) |
| API 통합 테스트 | `services/api/src/test/java/com/jobis/api/auth/AccountIntegrationTest.java`, `AuthIntegrationTest.java`, `PasswordResetIntegrationTest.java`, `SignupEmailVerificationIntegrationTest.java`, `FindEmailIntegrationTest.java` |
| 웹 계정·복구 화면 | `apps/web/src/features/account/`, `apps/web/src/features/auth/`, `apps/web/src/app/(site)/account/`, `apps/web/src/app/(site)/auth/` |

## 검증한 내용

- H2 통합 테스트로 자체 가입 전 이메일 인증 필수·이메일 일치·만료·재사용·요청 제한, 로그인·세션·잠금·Google 가입·연결, 기존 회원 이메일 일회 인증, 비밀번호 변경, 계정 탈퇴를 확인한다. 탈퇴는 여러 기기 Jobis 세션 차단, PC 기기 자격 401 무효화, 비밀번호 재설정 토큰 삭제를 함께 확인한다. 비밀번호 재설정은 동일 202 응답·로컬 계정만 발송·해시 저장·재발급 무효화·만료·원자적 일회 사용·전 세션 폐기·이메일/IP 제한을 확인한다.
- 아이디 찾기는 가입 시 이름·번호 정규화 저장, 부분 입력·형식 오류 거부, 가린 이메일만 응답, 여러 계정 안내, 탈퇴·관리자 계정 제외, 탈퇴 시 이름·번호 삭제, 내 계정 등록, 이름·번호와 IP 요청 제한을 H2 통합 테스트로 확인한다.
- 개인정보 컬럼 암호화는 DB에 평문이 없는지(회원·관리자 프로필·문의·지원용 이력), 같은 번호의 암호문이 서로 다르고 해시만 같은지, 탈퇴 API 호출 뒤 암호문과 해시가 비는지, 키가 없거나 형식이 틀리면 시작에 실패하는지, V54 변환, 키 교체 재암호화와 교체 중 아이디 찾기를 H2 테스트로 확인한다. 로컬 MySQL 8.0에서 V53~V55 적용과 가입·아이디 찾기를 확인했다(2026-11-12, 변환할 기존 평문은 0건). 기존 평문이 있는 DB의 실제 변환은 개발 서버 배포에서 확인한다.
- Flyway 마이그레이션의 모든 `app_member` 외래 키를 삭제 또는 근거 있는 보존으로 분류하는 회귀 검사와 실제 `MaterialStorage` 파일 삭제 실패·재시도 검사를 실행한다.
- 웹 개인 기능 테스트로 API 경로·CSRF 헤더·비밀번호 폼·탈퇴 재인증·이메일 확인·비밀번호 재설정 상태 화면을 확인한다.
- 이번 가입 전 이메일 인증 API 통합 테스트는 작성했지만 현재 개발 PC에 Maven과 Java 21이 없어 로컬에서 실행하지 못했다. Linux CI 또는 개발 서버에서 실행 결과를 확인해야 한다.
- 현재 개발 PC에는 Docker/MySQL 실행 명령이 없어 Flyway V14·V19·V20의 실제 MySQL 적용은 아직 검증하지 않았다.
- 실제 SMTP 계정과 외부 수신함을 사용한 전송·도착 검증은 서버 환경 설정 후 별도로 수행해야 한다.

## 보완이 필요한 점

1. 비밀번호 재설정·로그인·계정 변경의 보안 이벤트 모니터링과 사용자 알림을 적용한다.
2. 다중 API 인스턴스로 확장할 때 로그인 접속 주소 제한과 회원가입 인증·비밀번호 재설정 이메일/IP 제한을 공유 저장소 기반으로 전환하고 기기 기준 제한을 검토한다.
3. 약관·개인정보처리방침의 실제 문구·버전·법적 보존 기간을 확정한다.
4. 전체 기기 세션 조회·개별 로그아웃과 만료 세션 정리 작업을 구현한다.
5. 백업 최대 보존 기간과 복원 후 탈퇴 삭제 재적용 원장을 확정·구현하고 실제 개발 백업으로 검증한다.
6. 실제 MySQL에서 V14·V19·V20 적용·롤백/백업·잠금 영향을 검증한다.
7. 운영 도메인의 CORS, 쿠키 Domain/SameSite/Secure, TLS 종료 설정을 검증한다.
8. Google 연결 해제·교체와 Google 전용 회원의 비밀번호 추가 정책을 구현한다.
