# 서버 공통 DB ERD (MySQL)

- 기준: [ADR-0006](../adr/0006-mysql-database.md), [요구사항 명세서 v0.15](../requirements.md), [ADR-0010](../adr/0010-web-first-server-auto-apply.md)·[0011](../adr/0011-runner-service.md)·[0014](../adr/0014-local-email-password-authentication.md)·[0047](../adr/0047-google-oidc-login.md)·[0085](../adr/0085-signup-email-verification.md)
- DDL과 컬럼 설명: [server-schema.sql](server-schema.sql)
- 표기 규칙: [README](README.md)

이 문서는 중앙 공개·공통 영역이다. 개인 이력·자소서·지원 상태는 같은 중앙 MySQL의 [개인 ERD](personal-erd.md), 실행·승인은 [실행 ERD](execution-erd.md)에 둔다. 커뮤니티·기업 통계·전공별 추천은 후속 기능이며 제외 테이블은 개념 기록이다. 교육공고·인턴 전용·채팅·과외·합격코치는 2026-10-21 와이어프레임에서 삭제되어 테이블을 두지 않는다.

## ① 계정

```mermaid
erDiagram
    app_member {
        BIGINT id PK
        VARCHAR email UK "로그인 식별자"
        VARCHAR nickname UK
        VARCHAR real_name_enc "암호문, 아이디 찾기용, 선택"
        VARCHAR phone_number_enc "암호문, 미인증, 선택"
        VARCHAR phone_number_hash "검색용 해시"
        VARCHAR role "USER | ADMIN"
        VARCHAR status "ACTIVE | SUSPENDED | WITHDRAWN"
        DATETIME suspended_at
        VARCHAR suspend_reason
        DATETIME suspended_until "정지 종료, 정지 중 NULL = 영구"
        DATETIME terms_agreed_at "ADMIN은 NULL"
        DATETIME privacy_agreed_at "ADMIN은 NULL"
        DATETIME email_verified_at
        DATETIME deleted_at "탈퇴"
    }
    app_member ||--o| member_credential : "비밀번호 자격증명"
    member_credential {
        BIGINT member_id PK, FK
        VARCHAR password_hash "BCrypt"
        INT failed_login_attempts
        DATETIME locked_until
        DATETIME password_changed_at
        BOOLEAN password_change_required "발급 관리자 초기 비밀번호"
    }
    app_member ||--o{ member_oauth_identity : "외부 인증 연결"
    member_oauth_identity {
        BIGINT id PK
        BIGINT member_id FK
        VARCHAR provider "GOOGLE"
        VARCHAR provider_subject UK "Google sub"
        VARCHAR provider_email "최근 검증 이메일"
        BOOLEAN email_verified
        DATETIME last_login_at
    }
    app_member ||--o{ member_session : "로그인 세션"
    member_session {
        BIGINT id PK
        BIGINT member_id FK
        CHAR session_token_hash UK "원문 저장 안 함"
        VARCHAR browser_label
        DATETIME expires_at
        DATETIME last_seen_at
        DATETIME revoked_at "NULL=유효"
    }
    app_member ||--o{ member_email_verification : "이메일 인증 요청"
    member_email_verification {
        BIGINT id PK
        BIGINT member_id FK
        VARCHAR email_snapshot
        CHAR token_hash UK "원문 저장 안 함"
        DATETIME expires_at
        DATETIME consumed_at
    }
    signup_email_verification {
        BIGINT id PK
        VARCHAR email
        CHAR token_hash UK "원문 저장 안 함"
        DATETIME expires_at
        DATETIME consumed_at
        DATETIME created_at
    }
    app_member ||--o{ member_password_reset : "비밀번호 재설정 요청"
    member_password_reset {
        BIGINT id PK
        BIGINT member_id FK
        CHAR token_hash UK "원문 저장 안 함"
        DATETIME expires_at
        DATETIME consumed_at
        DATETIME created_at
    }
    account_file_deletion {
        BIGINT id PK
        BIGINT member_id "탈퇴 회원 식별"
        VARCHAR storage_key UK
        INT attempts
        DATETIME completed_at
    }
```

- 회원은 소문자로 정규화한 이메일로 식별하며 DB 고유 제약으로 중복을 막는다.
- 비밀번호는 `member_credential.password_hash`에 BCrypt 해시만 저장하고 원문은 저장하지 않는다. 연속 실패 5회 시 15분 잠근다.
- Google 로그인은 검증한 ID 토큰의 `sub`를 `member_oauth_identity`에 저장한다. 이메일만 같은 자체 계정과 자동 병합하지 않고 로그인한 회원이 명시적으로 연결한다.
- 이름·휴대폰 번호는 아이디 찾기용으로만 받는다. 번호는 인증하지 않고 숫자만 남기며, 탈퇴 시 비운다([ADR-0089](../adr/0089-member-identity-and-find-email.md)). 광고 수신 동의는 받지 않는다.
- 이름·휴대폰 번호(`real_name_enc`·`phone_number_enc`), 관리자 실명·업무 연락처(`admin_profile.real_name_enc`·`work_phone_enc`), 문의 답변 이메일(`inquiry.reply_email_enc`)은 AES-256-GCM 암호문(`v1:<키 ID>:<Base64URL>`)으로 저장하고 CHECK 제약으로 그 형식만 받는다. 암호문으로는 검색할 수 없어 아이디 찾기는 휴대폰 번호의 HMAC-SHA256 해시(`phone_number_hash`, `idx_member_phone_hash`)로 조회한다. 키는 DB 밖(API 환경 변수)에 둔다([ADR-0163](../adr/0163-pii-column-encryption.md)). 지원용 이력(`application_profile.rows_enc`)도 같은 방식으로 저장하며 이 표는 설계 DDL에 없고 Flyway에만 있다([README](README.md)). 문의 본문·대화 글·첨부 이미지도 같은 방식으로 저장한다([ADR-0165](../adr/0165-pii-encryption-content-scope.md)).
- 이용 정지(`SUSPENDED`)는 사유를 필수로 기록하고 로그인·자동 지원 실행을 막는다. 정지·해제의 수행자는 관리자 감사 로그에 남긴다 (WF-ADM-08).
- 관리자(`ADMIN`) 계정은 관리자가 발급하고 일반 회원을 승격하지 않는다. 초기 비밀번호면 `password_change_required = TRUE`이고 첫 로그인 때 바꾸기 전에는 다른 API를 쓸 수 없다. 관리자 계정은 서비스 이용자가 아니므로 약관·개인정보 동의 시각이 NULL이며, `USER`는 CHECK 제약으로 두 값을 필수로 둔다. 첫 관리자는 관리자가 없을 때만 환경변수로 만든다. 발급·이용 중지·첫 관리자 생성은 감사 로그에 남긴다 (WF-ADM-01, [ADR-0072](../adr/0072-admin-account-and-area.md)). 권한 단계·프로필·해지는 `admin_profile`에 둔다 ([ADR-0090](../adr/0090-admin-levels-and-revocation.md)).
- 로그인 세션은 256비트 불투명 토큰의 SHA-256 해시만 저장한다. Jobis 인증 세션과 runner가 암호화 보관하는 자동 지원용 채용 사이트 세션은 서로 분리한다.
- 자체 이메일 인증 토큰도 원문 대신 SHA-256 해시만 저장하고 만료·일회 사용·재발송 제한을 적용한다.
- 비밀번호 재설정 토큰도 원문 대신 SHA-256 해시만 저장한다. 새 토큰을 발급하면 기존 미사용 토큰을 무효화하고 조건부 갱신으로 한 번만 소비한다.
- 탈퇴 시 회원은 비식별 tombstone으로 남기고 인증·개인 자료를 삭제한다. 암호화 파일 삭제 실패는 `account_file_deletion`에서 재시도한다.

## ① 기업·공고

```mermaid
erDiagram
    company ||--o{ job_posting : "모집"
    company |o--o{ company : "병합(대표 기업)"
    job_posting ||--|{ job_posting_position : "직무"
    job_category |o--o{ job_posting_position : "분류"
    job_posting_position ||--o{ job_posting_question : "문항"
    job_posting ||--o{ job_posting_tag : "특징"

    company {
        BIGINT id PK
        VARCHAR name
        VARCHAR normalized_name "중복 판단"
        VARCHAR business_registration_no UK "NULL 허용"
        VARCHAR headquarters_address
        VARCHAR company_type "NULL=미확인"
        BIGINT merged_into_id FK "병합 대표 기업"
        DATETIME merged_at
    }
    job_category {
        BIGINT id PK
        VARCHAR name UK
        SMALLINT sort_order
    }
    job_posting {
        BIGINT id PK
        BIGINT company_id FK
        BIGINT crawl_source_id FK "② 수집, 수동이면 NULL"
        VARCHAR origin "COLLECTED | MANUAL"
        BIGINT registered_by FK "수동 등록 관리자"
        VARBINARY source_posting_key "출처 공고 ID"
        VARBINARY normalized_source_url "수동·수집 연결"
        VARCHAR title
        VARCHAR visibility "VISIBLE | HIDDEN | UNPUBLISHED"
        VARCHAR deadline_type "FIXED | ROLLING | UNTIL_FILLED"
        DATETIME start_at
        DATETIME end_at
        VARCHAR end_precision "DATETIME | DATE"
        VARCHAR status "PUBLISHED | NEEDS_REVIEW | CLOSED | SOURCE_UNREACHABLE"
        INT version
        DATETIME last_collected_at
        DATETIME deleted_at
    }
    job_posting_position {
        BIGINT id PK
        BIGINT job_posting_id FK
        BIGINT job_category_id FK "NULL=미분류"
        VARCHAR employment_type "NEW | EXPERIENCED | INTERN | CONTRACT"
        VARCHAR question_status "CONFIRMED | NONE | UNKNOWN"
    }
    job_posting_question {
        BIGINT id PK
        BIGINT position_id FK
        SMALLINT sort_order
        TEXT question
        INT limit_value
        VARCHAR limit_unit "CHAR | BYTE"
        BOOLEAN includes_whitespace "NULL=미확인"
    }
    job_posting_tag {
        BIGINT id PK
        BIGINT job_posting_id FK
        VARCHAR name "표시 전용"
    }
```

| 규칙 | 내용 |
| --- | --- |
| 기업 중복 판단 | 사업자등록번호 → 정규화한 기업명 + 본사 소재지 → 판단 불가 시 자동 병합하지 않고 공고를 `NEEDS_REVIEW`로 둔다 |
| 공고 중복 판단 | `crawl_source_id + source_posting_key`. 출처 공고 ID가 없으면 정규화한 원문 URL을 사용한다. UTF-8 바이트(VARBINARY)를 저장하여 경로·쿼리·ID 대소문자를 구분한다. scheme/host만 소문자화하고 경로를 임의 소문자화하지 않는다. 1500바이트 초과는 수집 오류로 분리한다 |
| 일정 | UTC로 저장하고 정밀도(`DATETIME`/`DATE`)를 함께 둔다. 시각이 없는 원문을 23:59로 확정하지 않는다 |
| 채용형태 | 직무 단위에 둔다. 공고 단위 값은 직무 값을 모아 계산한다 |
| 미확인 | 원문에서 확인하지 못한 값은 `NULL`로 두고 조건 충족으로 판단하지 않는다 |
| 집계 지표 | 조회·즐겨찾기·작성자 수는 집계 정책이 없어 저장하지 않는다 |
| 수동 등록 | 수집 자체가 실패한 공고만 관리자가 `origin = MANUAL`로 등록한다(등록자·사유 필수). 같은 원문 URL은 한 번만 수동 등록할 수 있다. 이후 같은 공고가 수집되면 `normalized_source_url`로 찾아 출처를 연결하고 새로 만들지 않으며, 수동 입력값과 다르면 `NEEDS_REVIEW` (WF-ADM-05, WA-39) |
| 게시 관리 | 관리자 조작은 `visibility`, 수집 결과는 `status`로 분리한다. `VISIBLE`이 아니면 목록·달력·상세에서 숨기고 개인 자소서의 공고 연결은 유지한다 (WF-ADM-06) |
| 기업 병합 | 중복 기업은 `merged_into_id`로 대표 기업을 가리키고, 공고는 대표 기업으로 조회한다. 이력은 감사 로그 (WF-ADM-07) |

## ② 수집

수집 담당(`services/ai`) 검토 (확인 필요)

```mermaid
erDiagram
    crawl_source ||--o{ crawl_run : "실행"
    crawl_source ||--o{ job_posting : "출처"
    crawl_run ||--o{ crawl_run_item : "URL별 결과"
    crawl_run_item }o--o| job_posting : "연결"
    crawl_run_item ||--o{ crawl_document : "원문"
    job_posting ||--o{ crawl_document : "원문"
    job_posting ||--|{ job_posting_version : "변경 기록"
    crawl_run |o--o{ job_posting_version : "생성"
    job_posting ||--o{ job_posting_field_evidence : "추출 근거"
    crawl_document |o--o{ job_posting_field_evidence : "근거 위치"
    job_posting ||--o{ job_posting_correction : "보정"
    app_member ||--o{ job_posting_correction : "운영자"

    crawl_source {
        BIGINT id PK
        VARCHAR name UK
        BOOLEAN enabled
        INT crawl_interval_minutes "V-01"
        INT request_delay_ms "V-01"
        TINYINT max_retry "V-01"
    }
    crawl_run {
        BIGINT id PK
        BIGINT crawl_source_id FK
        VARCHAR trigger_type "SCHEDULED | MANUAL"
        VARCHAR status "RUNNING | SUCCEEDED | PARTIAL | FAILED"
        DATETIME started_at
        DATETIME finished_at
        INT attempt_count
        VARCHAR lease_owner
        DATETIME lease_expires_at "실행권 만료"
    }
    crawl_run_item {
        BIGINT id PK
        BIGINT crawl_run_id FK
        BIGINT job_posting_id FK "NULL 허용"
        VARCHAR result "CREATED | UPDATED | UNCHANGED | NEEDS_REVIEW | FAILED"
        VARCHAR error_code
        TINYINT retry_count
    }
    crawl_document {
        BIGINT id PK
        BIGINT crawl_run_item_id FK
        BIGINT job_posting_id FK "NULL 허용"
        VARCHAR document_type "HTML | PDF | IMAGE"
        CHAR content_hash "SHA-256"
        LONGTEXT content_text "HTML"
        LONGTEXT extracted_text
        VARCHAR file_path "PDF·IMAGE"
        VARCHAR extract_status
    }
    job_posting_version {
        BIGINT id PK
        BIGINT job_posting_id FK
        INT version
        JSON changed_fields
        JSON snapshot "전체 스냅샷"
        BIGINT crawl_run_id FK "보정이면 NULL"
    }
    job_posting_field_evidence {
        BIGINT id PK
        BIGINT job_posting_id FK
        INT version
        VARCHAR field_name
        TEXT evidence_text
        VARCHAR extraction_method "RULE | AI"
    }
    job_posting_correction {
        BIGINT id PK
        BIGINT job_posting_id FK
        VARCHAR field_name
        TEXT after_value
        BIGINT corrected_by FK
        BOOLEAN active "TRUE면 덮어쓰기 금지"
    }
```

| 규칙 | 내용 |
| --- | --- |
| 변경 감지 | 원문의 `content_hash`가 이전 수집과 같으면 변경 없음. 다르면 항목을 다시 추출해 비교하고, 바뀌었으면 `job_posting.version`을 올리고 `job_posting_version`에 전체 스냅샷을 남긴다 |
| 실행권 | 수집기는 `lease_owner`·`lease_expires_at`으로 실행권을 잡고 연장한다. 만료되면 다른 수집기가 이어받고 `attempt_count`를 올린다 |
| 실패 처리 | URL별 결과를 `crawl_run_item`에 남긴다. 재시도는 `crawl_source.max_retry`까지만 한다. 접근 실패만으로 공고를 마감하지 않는다 |
| 원문 보관 | HTML과 추출 텍스트는 DB, PDF·이미지 바이너리는 서버 디스크에 두고 경로만 저장한다. 보관 위치는 인프라 담당과 협의 (논의 필요) |
| 보정 | `active = TRUE`인 보정 항목은 수집기가 덮어쓰지 않는다. 원문 값이 바뀌면 공고를 `NEEDS_REVIEW`로 둔다 |
| 버전 추적 | 중앙 자소서는 작성에 사용한 공고 버전을 기록하고, 필요하면 `snapshot`으로 당시 문항을 다시 보여준다 |

## ③ 문의·AI 이용 한도·멤버십

```mermaid
erDiagram
    app_member ||--o{ inquiry : "문의"
    inquiry ||--o{ inquiry_message : "대화"
    app_member ||--o{ inquiry_message : "작성(회원·관리자)"
    inquiry ||--o{ inquiry_attachment : "첨부"
    inquiry_message |o--o{ inquiry_attachment : "글 첨부"
    app_member ||--o{ ai_usage : "이용량"
    app_member ||--o{ membership_order : "이용권 주문"
    app_member ||--o{ member_membership : "PLUS 이용 기간"
    membership_order |o--o| member_membership : "결제로 부여"

    inquiry {
        BIGINT id PK
        VARCHAR inquiry_no UK "INQ-YYYYMMDD-NNNN"
        BIGINT member_id FK
        CHAR client_request_id "회원별 UK, 재전송 방지"
        VARCHAR inquiry_type
        MEDIUMTEXT content_enc "암호문, 문의 내용"
        VARCHAR reply_email_enc "암호문, 선택, 답변 등록 안내 메일"
        VARCHAR posting_id "오류 신고, FK 없음"
        VARCHAR posting_url "오류 신고"
        VARCHAR status "RECEIVED | IN_PROGRESS | ANSWERED | CLOSED"
        DATETIME answered_at "첫 답변"
        DATETIME last_answered_at "자동 종료 기준"
        DATETIME closed_at "CLOSED 시각, 보관 기준"
        VARCHAR closed_reason
        DATETIME privacy_agreed_at
    }
    inquiry_message {
        BIGINT id PK
        BIGINT inquiry_id FK
        VARCHAR author_type "USER | ADMIN"
        BIGINT author_member_id FK
        MEDIUMTEXT body_enc "암호문, 글 내용"
        CHAR client_request_id "문의별 UK"
    }
    inquiry_attachment {
        BIGINT id PK
        BIGINT inquiry_id FK
        BIGINT message_id FK "NULL=첫 문의"
        MEDIUMTEXT content_enc "암호문, 중앙 DB 저장"
        VARCHAR content_type "이미지만"
        INT size_bytes "2MiB 이하"
    }
    ai_usage {
        BIGINT id PK
        BIGINT member_id FK
        DATE usage_date
        VARCHAR task_type
        INT request_count
    }
    membership_order {
        CHAR id PK "UUID, 토스 orderId"
        BIGINT member_id FK
        VARCHAR plan "PLUS"
        SMALLINT period_days
        INT amount "서버가 정한 금액"
        BOOLEAN test_payment
        VARCHAR status "READY | PAID | FAILED | CANCELED"
        VARCHAR payment_key UK
        DATETIME approved_at
        DATETIME canceled_at
    }
    member_membership {
        BIGINT id PK
        BIGINT member_id FK
        VARCHAR plan "PLUS"
        VARCHAR source "PAYMENT | ADMIN"
        CHAR order_id FK "UK, PAYMENT만"
        DATETIME starts_at
        DATETIME ends_at
        INT ai_request_count "환불 판단"
        DATETIME revoked_at
        VARCHAR revoke_reason "REFUND | ADMIN_REVOKE"
    }
```

| 규칙 | 내용 |
| --- | --- |
| 문의 대상 | 회원만 문의한다. 답변은 앱 안에서 조회한다 |
| 중복 접수 | 웹이 문의 창을 열 때 만든 요청 ID를 `(member_id, client_request_id)` 고유 제약으로 검사한다. 같은 요청을 다시 보내면 처음 접수번호를 돌려준다 |
| 공고 오류 신고 | 중앙 공고 표가 없어 공개 공고 API의 문자열 ID와 상세 주소를 FK 없이 저장한다 ([ADR-0072](../adr/0072-admin-account-and-area.md)) |
| 대화 | 첫 질문은 `inquiry.content_enc`, 이후 사용자 추가 질문·관리자 답변은 `inquiry_message`에 시간순으로 쌓는다. 관리자 답변 → `ANSWERED`, 사용자 추가 질문 → `RECEIVED`. 글도 (문의, 요청 ID) 고유 제약으로 두 번 저장되지 않는다. 수정·삭제는 없다 ([ADR-0073](../adr/0073-inquiry-conversation.md)) |
| 첨부 | 이미지만, 글당 최대 3개, 각 2MiB 이하, 문의당 10개. `message_id`가 NULL이면 첫 문의의 첨부. 파일 내용은 중앙 DB에 저장해 DB 교체(ADR-0018)·백업과 함께 움직인다 ([ADR-0072](../adr/0072-admin-account-and-area.md), ADR-0073) |
| 본문 암호화 | 문의 내용(`inquiry.content_enc`), 대화 글(`inquiry_message.body_enc`), 첨부 이미지(`inquiry_attachment.content_enc`)는 회원 이름·휴대폰 번호와 같은 AES-256-GCM 암호문(`v1:<키 ID>:<Base64URL>`)으로 저장하고 CHECK로 그 형식만 받는다. 이미지도 같은 글자 형식이라 저장 크기가 원본의 약 1.33배다. 본문은 SQL로 검색할 수 없고, 관리자 목록은 번호·상태·종류로 찾는다 ([ADR-0165](../adr/0165-pii-encryption-content-scope.md)) |
| 종료·보관 | 관리자가 사유를 적어 종료하거나, `ANSWERED` 상태로 마지막 답변(`last_answered_at`) 뒤 7일이 지나면 자동 종료(`closed_reason` = 자동 종료)한다. `CLOSED`에는 더 쓸 수 없다. `closed_at`부터 30일이 지나면 대화·첨부와 행을 실제 삭제한다. 기간은 TD-03에서 확정 (확인 필요) |
| AI 한도 | 회원·날짜·작업별 요청 수를 집계해 한도와 비교한다. 날짜는 KST 자정 기준이다. 본문은 저장하지 않고, 한도 값은 등급(FREE·PLUS)별 서버 설정으로 둔다. AI 서비스 호출 전에 오늘 행을 원자적으로 1 올리며 비교하고, 넘으면 호출하지 않는다 ([ADR-0149](../adr/0149-membership-test-payment.md)) |
| 등급 | 지금 시각이 `starts_at`~`ends_at` 안이고 회수되지 않은 `member_membership` 행이 있으면 PLUS, 없으면 FREE다. FREE는 행을 두지 않고, 만료 처리 작업도 없다. 이미 PLUS면 새 기간을 현재 만료 시각부터 이어 붙인다 |
| 테스트 결제 | 토스페이먼츠 테스트 키로만 결제한다. 주문 생성 때 서버가 금액·기간을 정해 `READY`로 저장하고, 승인 요청의 금액·회원을 대조한 뒤 승인한다. `READY`인 주문만 상태 조건부 갱신으로 `PAID`가 되어 중복 승인이 막히고, 주문당 이용 기간은 하나(`order_id` 고유)다 |
| 환불·회수 | 결제 후 7일 이내, 그 기간의 `ai_request_count` 0, 뒤에 이어 산 기간이 없을 때만 전액 취소한다. 취소하면 주문은 `CANCELED`, 기간은 `REFUND`로 회수한다. 관리자 회수(`ADMIN_REVOKE`)는 관리자 부여분만 할 수 있다 |
| 탈퇴 | `membership_order`는 운영 기록으로 보존하고 `member_membership`·`ai_usage`는 계정과 함께 삭제한다. 운영 DB 교체(ADR-0018) 때 운영에서 만든 주문은 사라진다 |

## ④ 후속: 커뮤니티

명세서 범위는 후속(WF-CMT, 신고 처리 WF-ADM-13)이며 첫 출시 완료 조건에 포함되지 않는다. 2026-10-23 커뮤니티 정책(요구사항 5.14.1절)에 맞춰 차단 테이블과 사용자 신고를 추가했다. AI 페르소나(WF-CMT-03)는 2026-11-03 제외해 테이블을 두지 않는다.

```mermaid
erDiagram
    app_member ||--o{ community_post : "작성"
    community_topic |o--o{ community_post : "주제"
    app_member ||--o{ community_topic : "생성"
    community_post ||--o{ community_comment : "댓글"
    app_member ||--o{ community_comment : "작성"
    community_post ||--o{ community_post_like : "좋아요"
    community_post ||--o{ community_post_view : "조회 기록"
    app_member ||--o{ community_post_view : "조회"
    community_post ||--o{ community_poll_option : "선택지"
    community_post ||--o{ community_poll_vote : "투표"
    community_poll_option ||--o{ community_poll_vote : "선택"
    app_member ||--o{ community_member_block : "차단함"
    app_member ||--o{ community_member_block : "차단됨"
    app_member ||--o{ content_report : "신고"

    community_topic {
        BIGINT id PK
        VARCHAR name
        VARCHAR normalized_name UK
        BIGINT created_by FK
    }
    community_post {
        BIGINT id PK
        BIGINT member_id FK
        BIGINT topic_id FK "주제 0~1개"
        VARCHAR post_type "NORMAL | POLL"
        VARCHAR title
        INT view_count
        INT like_count
        INT comment_count
        DATETIME deleted_at "관리자 숨김"
        DATETIME author_deleted_at "작성자 삭제"
    }
    community_comment {
        BIGINT id PK
        BIGINT post_id FK
        BIGINT member_id FK
        DATETIME deleted_at
    }
    community_post_like {
        BIGINT post_id PK, FK
        BIGINT member_id PK, FK
    }
    community_post_view {
        BIGINT post_id PK, FK
        BIGINT member_id PK, FK
        DATE view_date PK "KST 날짜"
    }
    community_poll_option {
        BIGINT id PK
        BIGINT post_id FK
        SMALLINT sort_order
        VARCHAR label
    }
    community_poll_vote {
        BIGINT post_id PK, FK
        BIGINT member_id PK, FK
        BIGINT poll_option_id FK
    }
    community_member_block {
        BIGINT blocker_id PK, FK
        BIGINT blocked_id PK, FK
    }
    content_report {
        BIGINT id PK
        VARCHAR target_type "POST | COMMENT | MEMBER"
        BIGINT target_id "FK 없음"
        BIGINT reporter_id FK
        VARCHAR status "RECEIVED | RESOLVED | REJECTED"
        BIGINT handled_by FK
        DATETIME handled_at
    }
```

| 규칙 | 내용 |
| --- | --- |
| 작성자 | 게시글 작성자는 회원이다. 작성자는 닉네임(가명)만 응답에 포함하고 이메일 등 개인 정보는 내보내지 않는다 |
| 집계 수 | 좋아요·댓글·조회 수는 글 테이블에 두고 애플리케이션이 같은 트랜잭션에서 원자적으로(`x = x + 1`) 갱신한다. 조회 수는 회원이 같은 글을 KST 날짜당 한 번만 올린다. 그날 첫 조회인지는 `community_post_view`의 `(post_id, member_id, view_date)` PK로 판단하고, 작성자 본인의 조회는 기록·증가하지 않는다 |
| 정렬 | 인기순 `like_count`, 조회순 `view_count`, 댓글순 `comment_count`, 최신순 `created_at`. 모두 내림차순이고 같으면 `id` 내림차순 |
| 인기글 | 사이드바 "지금 인기 있는 글"은 최근 48시간 안에 작성된 글을 감쇠 점수 `(좋아요×3 + 댓글×2 + 조회×1) × 0.5^(경과 시간 / 24시간)` 내림차순(같으면 `id` 내림차순)으로 10개 보여준다. 48시간은 작성 시각 기준이다. DB는 기본 점수 상위 200개 후보만 고르고 감쇠는 애플리케이션이 계산한다. 주제 화면의 주제별 인기 글은 같은 기준에 `topic_id` 조건만 더하며 `(topic_id, created_at)` 인덱스를 쓴다 |
| 조회 기록 | `community_post_view`는 그날 첫 조회만 한 행으로 남긴다(`INSERT IGNORE`, 동시 요청도 PK로 한 번만 센다). 보관 기간(기본 7일, `COMMUNITY_VIEW_RETENTION`)이 지난 날짜는 매일 03:50(KST) 정리 작업이 지우고, 글의 `view_count`는 그대로 둔다. 탈퇴하면 회원의 조회 기록을 함께 지운다 |
| 좋아요 | 1인 1회. `(post_id, member_id)` PK로 중복을 막고 취소하면 행을 삭제한다 |
| 투표 | 투표 글은 제목이 질문이고 선택지는 2~5개다. 1인 1표이며 `(post_id, member_id)` PK로 중복 투표를 막는다. 투표 후 변경·취소는 없다 |
| 수정·삭제 | 글 수정은 없고, 작성자는 본인 글을 삭제(숨김)할 수 있다. 행은 지우지 않고 `author_deleted_at`에 기록하며 되돌리지 않는다. 댓글은 수정·삭제할 수 없다. `deleted_at`은 관리자 신고 처리(WF-ADM-13)·이용 정지로 숨길 때만 쓰고, 관리자가 복구해도 `author_deleted_at`은 그대로라 작성자가 삭제한 글은 다시 보이지 않는다. 보이는 글은 두 컬럼이 모두 NULL인 글이다. 댓글을 숨기면 글의 `comment_count`를 1 줄이고 복구하면 1 늘린다 |
| 차단 | 단방향. 차단한 회원에게만 상대의 글·댓글을 목록·상세·사용자별 목록에서 숨긴다. 자기 자신은 차단할 수 없다 (CHECK 제약) |
| 주제 | 글당 0~1개(WF-CMT-07). 이름은 공백 정리 후 1~30자, 글자·숫자·공백과 `· & - + .`만 허용한다. 공백을 뺀 소문자 이름(`normalized_name`, UNIQUE)이 같으면 같은 주제로 보고 처음 만든 이름을 표시한다. 글 작성 때 같은 주제가 있으면 재사용하고 없으면 만든다. 글 수는 저장하지 않고 관리자 숨김·작성자 삭제를 뺀 글만 조회할 때 센다. 주제별 목록은 `(topic_id, created_at)` 인덱스를 쓴다 |
| 신고 | 신고는 대상 종류(글·댓글·사용자) + ID로 공통 관리하며 같은 대상 중복 신고 불가. 관리자 신고 관리에서 접수 상태별로 조회하고, 같은 대상의 접수 신고를 묶어 한 번에 처리한다. 처리 사유는 감사 로그(`REPORT_HIDE`·`REPORT_RESTORE`·`REPORT_REJECT`)에 남긴다 |
| 제외 | 대댓글·팔로우는 설계하지 않는다 |

## ④ 후속: 기업 통계·전공별 추천

```mermaid
erDiagram
    company ||--o{ company_stat : "통계"
    job_posting_position |o--o{ company_stat : "직무별"
    job_category ||--o{ major_job_category_map : "전공 연결"

    company_stat {
        BIGINT id PK
        BIGINT company_id FK
        BIGINT position_id FK "직무별이면"
        VARCHAR stat_type "논의 필요"
        VARCHAR value
        VARCHAR source_name
        INT sample_size
        DATE as_of_date
    }
    major_job_category_map {
        BIGINT id PK
        VARCHAR major_name
        BIGINT job_category_id FK
    }
```

| 규칙 | 내용 |
| --- | --- |
| 기업 통계 | 출처·기준 시점이 있는 값만 저장한다. 지원자 분석 외 통계의 출처는 (논의 필요) |
| 전공별 추천 | 전공 → 직무 분류 조건 필터. 통계 기반·AI 추천으로 표현하지 않는다. 연결 데이터 출처 (논의 필요) |

## 미채택 지원자 분석안

`applicant_stat_contribution`은 실행 DDL에서 제거하고 [별도 제안](proposals/applicant-statistics.md)으로 분리했다. 회원·직무·학교·점수와 연결된 행을 익명 데이터라고 표현하지 않는다. 중앙 개인 원본 저장 결정은 공개 지원자 통계나 학습 재사용의 승인이 아니다.

## 공지사항

WF-ADM-10(필수) 기준이다. 게시·내림 이력은 관리자 감사 로그에 남긴다.

```mermaid
erDiagram
    app_member ||--o{ notice : "작성(운영자)"

    notice {
        BIGINT id PK
        VARCHAR title
        MEDIUMTEXT body
        BOOLEAN pinned
        DATETIME published_at "NULL=비공개"
        BIGINT created_by FK
        DATETIME deleted_at "NULL 아니면 삭제 대기, 10일 뒤 실제 삭제"
    }
```

## ⑤ 제외 범위 (테이블만)

명세서의 제외 범위(WF-REF-02·03)다. 기능을 제공하지 않으므로 테이블 이름·용도·PK·FK만 기록하고 DDL은 작성하지 않는다. 채택하게 되면 범위 변경 후 상세 설계한다.

```mermaid
erDiagram
    headhunter ||--o{ job_offer : "제안"
    app_member ||--o{ job_offer : "받음"
    company ||--o{ company_member : "기업 회원"
    app_member ||--o| company_member : "계정"
    company_member ||--o{ company_posting_request : "공고 등록 요청"
    company |o--o{ ad_campaign : "광고주"
    app_member |o--o{ partnership_inquiry : "제휴 문의"

    headhunter {
        BIGINT id PK
    }
    job_offer {
        BIGINT id PK
        BIGINT headhunter_id FK
        BIGINT member_id FK
    }
    company_member {
        BIGINT id PK
        BIGINT member_id FK
        BIGINT company_id FK
    }
    company_posting_request {
        BIGINT id PK
        BIGINT company_member_id FK
    }
    external_activity {
        BIGINT id PK
    }
    blog_post {
        BIGINT id PK
        BIGINT created_by FK
    }
    ad_campaign {
        BIGINT id PK
        BIGINT company_id FK
    }
    partnership_inquiry {
        BIGINT id PK
        BIGINT member_id FK
    }
```

| 테이블 | 화면·메뉴 | 용도 |
| --- | --- | --- |
| `headhunter`, `job_offer` | 경력기술서의 입사 제안 | 헤드헌터, 회원이 받은 입사 제안 |
| `company_member`, `company_posting_request` | 기업서비스 · 채용공고등록 | 기업 회원 계정, 공고 등록 요청. 공고 공급은 자동 수집이며 이 경로로 대체하지 않는다 (WF-REF-03) |
| `external_activity` | 대외활동·공모전 | 대외활동 공고 |
| `blog_post` | 잡이스 블로그 | 블로그 글 (작성자: 운영자) |
| `ad_campaign`, `partnership_inquiry` | 광고예약, 광고/제휴, 제휴 제안 | 광고 집행, 제휴 문의 |

SNS 링크(인스타그램·유튜브·링크드인)와 기업고객 뉴스레터 링크는 고정 링크라 테이블을 두지 않는다.

## ⑥ 자동 지원 운영

ADR-0010·0011. 회원 소유가 아닌 운영 데이터이며, 실행 원장([실행 ERD](execution-erd.md))이 참조한다.

```mermaid
erDiagram
    apply_site {
        VARCHAR site_key PK "등록 도메인"
        VARCHAR display_name
        BOOLEAN auto_apply_supported
        BOOLEAN draft_save_supported "NULL=미확인"
        DATETIME verified_at "V-01"
    }
    runner_instance {
        VARCHAR id PK "lease_owner"
        VARCHAR host
        SMALLINT max_concurrency
        VARCHAR status "ONLINE | DRAINING | OFFLINE"
        DATETIME last_heartbeat_at
        DATETIME started_at
    }
```

| 규칙 | 내용 |
| --- | --- |
| 사이트 식별 | 지원 URL의 등록 도메인(소문자)을 `site_key`로 쓴다. 하위 도메인이 달라도 같은 로그인이면 같은 사이트 |
| 미지원 사이트 | `auto_apply_supported = FALSE`면 실행 전에 안내한다. 실제 값은 V-01 검증 후 채운다 |
| runner | runner는 DB 자격증명 없이 API로 생존 신호·상태를 보고한다. 생존 신호가 끊기면 그 runner의 실행권은 만료 후 확인 필요로 넘어간다 |

## ⑦ 관리자

WF-ADM-01·10. 관리자도 개인 이력·자소서 본문·첨부, 채용 사이트 세션, 원격 화면 내용을 볼 수 없다.

```mermaid
erDiagram
    app_member ||--o{ admin_audit_log : "행위(관리자)"
    app_member ||--o| admin_profile : "권한·프로필(관리자만)"
    app_member ||--o{ member_sanction : "제재 이력"
    app_member ||--o{ admin_privacy_access_log : "개인정보 조회(관리자)"

    admin_privacy_access_log {
        BIGINT id PK
        BIGINT admin_member_id FK
        VARCHAR action "MEMBER_LIST | MEMBER_DETAIL | MEMBER_EMAIL_VIEW | INQUIRY_DETAIL"
        VARCHAR target_type "MEMBER | INQUIRY, 목록은 NULL"
        BIGINT target_id
        JSON detail_json "조회 조건·결과 회원 ID"
        VARCHAR client_ip
        DATETIME created_at
    }

    member_sanction {
        BIGINT id PK
        BIGINT member_id FK
        VARCHAR sanction_type "WARNING | SUSPEND_3D | SUSPEND_7D | SUSPEND_30D | PERMANENT"
        VARCHAR reason
        DATETIME started_at
        DATETIME ends_at "기간 정지만"
        BIGINT created_by FK "관리자, 기존 정지 백필은 NULL"
        DATETIME released_at
        BIGINT released_by FK "NULL = 자동 해제·대체"
        VARCHAR release_reason
    }
    app_member ||--o{ faq : "작성(관리자)"

    admin_profile {
        BIGINT member_id PK,FK
        VARCHAR admin_level "SUPER | OPERATOR"
        VARCHAR real_name_enc "암호문, 발급 시 필수"
        VARCHAR department "소속·직무, 발급 시 필수"
        VARCHAR work_phone_enc "암호문, 선택, 해지 시 삭제"
        DATETIME revoked_at "NULL 아니면 해지(되돌릴 수 없음)"
    }

    admin_audit_log {
        BIGINT id PK
        BIGINT actor_member_id FK
        VARCHAR action "ADMIN_ACCOUNT_CREATE, MEMBER_SUSPEND, RUN_FORCE_STOP 등"
        VARCHAR target_type
        VARCHAR target_id "FK 없음"
        VARCHAR reason
        JSON detail_json "공개 필드 전후만"
        DATETIME created_at
    }
    faq {
        BIGINT id PK
        VARCHAR category "NEW_FEATURE | TROUBLESHOOTING | CUSTOM_USE | SELF_SERVICE"
        VARCHAR question
        TEXT answer
        SMALLINT sort_order
        BOOLEAN published
        BIGINT created_by FK
    }
```

| 규칙 | 내용 |
| --- | --- |
| 권한 단계 | 최고 관리자(`SUPER`)만 관리자 계정 발급·이용 중지·다시 사용·해지·권한 변경을 한다. 운영자(`OPERATOR`)는 공지·FAQ·문의·회원·신고. 첫 관리자는 최고 관리자, 새 발급 계정은 운영자다. 이용 중인 최고 관리자는 최소 1명을 유지한다 ([ADR-0090](../adr/0090-admin-levels-and-revocation.md)) |
| 해지 | 퇴사·자격 상실. `app_member.status = SUSPENDED` + `admin_profile.revoked_at`. 되돌릴 수 없고 세션을 모두 폐기한다. 업무 연락처만 지우고 실명·소속은 감사 로그 식별용으로 남긴다. 관리자 계정은 회원 탈퇴 대상이 아니다 |
| 회원 제재 | 경고는 기록만, 정지는 `app_member.status`·`suspended_until`과 함께 바꾼다. 재정지는 기존 정지를 대체, 영구 정지 중에는 해제 후 다시 정지. 기간 정지는 10분마다·로그인 시 자동 해제하고 해제 정보는 같은 행에 남긴다. 탈퇴해도 보존한다 ([ADR-0087](../adr/0087-member-sanctions.md)) |
| 개인정보 조회 기록 | 회원 목록·상세 조회, 전체 이메일 보기, 문의 상세 열람을 조회와 같은 요청에서 남긴다. 추가 전용, 2년 보관 후 정리, 최고 관리자만 점검 ([ADR-0088](../adr/0088-privacy-access-log.md)) |
| 감사 로그 | 추가 전용. 수정·삭제를 막기 위해 API용 DB 계정에는 INSERT·SELECT 권한만 준다. 보관 기간 (확인 필요, TD-03) |
| 대상 ID | 공개 ID(BIGINT)와 실행 ID(UUID)를 함께 담기 위해 문자열로 저장하고 FK를 두지 않는다 |
| 개인 자료 | `detail_json`에는 공개 필드의 변경 전후만 넣고 개인 본문·사이트 세션·원격 화면 내용은 넣지 않는다 |
| 문의 답변 | 관리자 답변은 `inquiry_message`(`author_type = ADMIN`)에 쌓고 감사 로그 `INQUIRY_ANSWER`(본문 제외), 상태 변경은 `INQUIRY_STATUS`에 남긴다. 자동 종료는 시스템 동작이라 서버 로그에만 남긴다 (WF-ADM-09, ADR-0073) |
| 실행 강제 중단 | `application_run.status = CANCELED`, `cancel_source = ADMIN`. 사유·수행자는 감사 로그(`RUN_FORCE_STOP`) (WF-ADM-11) |
