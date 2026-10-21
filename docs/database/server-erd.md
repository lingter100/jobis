# 서버 공통 DB ERD (MySQL)

- 기준: [ADR-0006](../adr/0006-mysql-database.md), [요구사항 명세서 v0.6](../requirements.md)
- DDL과 컬럼 설명: [server-schema.sql](server-schema.sql)
- 표기 규칙: [README](README.md)

이 문서는 중앙 공개·공통 영역이다. 개인 이력·자소서·지원 상태는 같은 중앙 MySQL의 [개인 ERD](personal-erd.md), 실행·승인은 [실행 ERD](execution-erd.md)에 둔다. 커뮤니티·채팅·교육은 후속 기능이며 제외 테이블은 개념 기록이다.

## ① 계정

```mermaid
erDiagram
    member {
        BIGINT id PK
        VARCHAR oauth_provider UK "GOOGLE"
        VARCHAR oauth_subject UK "OIDC sub"
        VARCHAR email "표시용"
        VARCHAR nickname UK
        VARCHAR role "USER | ADMIN"
        VARCHAR status "ACTIVE | SUSPENDED"
        DATETIME suspended_at
        VARCHAR suspend_reason
        DATETIME terms_agreed_at
        DATETIME privacy_agreed_at
        DATETIME deleted_at "탈퇴"
    }
    member ||--o{ member_session : "로그인 세션"
    member_session {
        BIGINT id PK
        BIGINT member_id FK
        CHAR refresh_token_hash UK "원문 저장 안 함"
        VARCHAR device_name
        DATETIME expires_at
        DATETIME revoked_at "NULL=유효"
    }
```

- 회원은 `oauth_provider + oauth_subject`로 식별한다. 이메일은 식별에 쓰지 않는다.
- 전화번호·광고 수신 동의는 받지 않는다.
- 이용 정지(`SUSPENDED`)는 사유를 필수로 기록하고 로그인·자동 지원 실행을 막는다. 역할 부여·회수와 정지·해제의 수행자는 관리자 감사 로그에 남긴다 (WF-ADM-01·08).
- 로그인 세션은 리프레시 토큰의 해시만 저장한다. 채용 사이트 세션은 서버에 두지 않는다.

## ① 기업·공고

```mermaid
erDiagram
    company ||--o{ job_posting : "모집"
    company |o--o{ company : "병합(대표 기업)"
    job_posting ||--|{ job_posting_position : "직무"
    job_category |o--o{ job_posting_position : "분류"
    job_posting_position ||--o{ job_posting_question : "문항"
    job_posting ||--o{ job_posting_tag : "특징"
    job_posting ||--o| job_posting_intern_condition : "인턴 조건"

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
    job_posting_intern_condition {
        BIGINT job_posting_id PK, FK
        VARCHAR conversion_type
        TINYINT period_months
        VARCHAR target
        BOOLEAN english_required "NULL=미확인"
        TINYINT work_days_per_week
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
    member ||--o{ job_posting_correction : "운영자"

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

## ③ 문의·AI 이용 한도

```mermaid
erDiagram
    member ||--o{ inquiry : "문의"
    member |o--o{ inquiry : "답변(운영자)"
    job_posting |o--o{ inquiry : "오류 신고"
    inquiry ||--o{ inquiry_attachment : "첨부"
    member ||--o{ ai_usage : "이용량"

    inquiry {
        BIGINT id PK
        VARCHAR inquiry_no UK "INQ-YYYYMMDD-NNNN"
        BIGINT member_id FK
        VARCHAR inquiry_type
        TEXT content
        VARCHAR reply_email
        BIGINT job_posting_id FK "오류 신고"
        VARCHAR status "RECEIVED | IN_PROGRESS | ANSWERED | CLOSED"
        TEXT answer
        BIGINT answered_by FK
        DATETIME closed_at "보관 기준"
        DATETIME privacy_agreed_at
    }
    inquiry_attachment {
        BIGINT id PK
        BIGINT inquiry_id FK
        VARCHAR file_path
        VARCHAR content_type "이미지만"
        INT size_bytes "5MiB 이하"
    }
    ai_usage {
        BIGINT id PK
        BIGINT member_id FK
        DATE usage_date
        VARCHAR task_type
        INT request_count
    }
```

| 규칙 | 내용 |
| --- | --- |
| 문의 대상 | 회원만 문의한다. 답변은 앱 안에서 조회한다 |
| 첨부 | 이미지만, 문의당 최대 3개, 각 5MiB 이하. 파일은 서버 디스크에 두고 경로만 저장한다 (논의 필요) |
| 보관 | 종료 후 30일이 지나면 첨부 파일과 행을 실제 삭제한다. 기간은 TD-03에서 확정 (확인 필요) |
| AI 한도 | 회원·날짜·작업별 요청 수를 집계해 한도와 비교한다. 날짜는 KST 자정 기준이다. 본문은 저장하지 않고, 한도 값은 서버 설정으로 둔다 |

## ④ 후속: 페르소나·커뮤니티·채팅

명세서 범위는 후속(WF-CMT, WF-CHAT)이며 첫 출시 완료 조건에 포함되지 않는다.

```mermaid
erDiagram
    company |o--o{ ai_persona : "기업 페르소나"
    member |o--o{ community_post : "작성"
    ai_persona |o--o{ community_post : "작성"
    community_post ||--o{ community_comment : "댓글"
    member ||--o{ community_comment : "작성"
    community_post ||--o{ community_post_like : "좋아요"
    community_post ||--o{ community_poll_option : "선택지"
    community_post ||--o{ community_poll_vote : "투표"
    community_poll_option ||--o{ community_poll_vote : "선택"
    company |o--o{ chat_room : "기업 채팅방"
    job_category |o--o{ chat_room : "직무 분류"
    chat_room ||--o{ chat_room_member : "참여"
    member ||--o{ chat_room_member : "참여"
    chat_room ||--o{ chat_message : "메시지"
    member ||--o{ chat_message : "보냄"
    member ||--o{ content_report : "신고"
    member ||--o{ chat_block : "차단"

    ai_persona {
        BIGINT id PK
        VARCHAR name UK
        BIGINT company_id FK
        BOOLEAN active
    }
    community_post {
        BIGINT id PK
        BIGINT member_id FK "둘 중 하나"
        BIGINT persona_id FK "둘 중 하나"
        VARCHAR post_type "NORMAL | POLL"
        VARCHAR title
        INT view_count
        INT like_count
        INT comment_count
        DATETIME deleted_at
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
    chat_room {
        BIGINT id PK
        VARCHAR room_type "ALL | COMPANY | TOPIC"
        BIGINT company_id FK
        BIGINT job_category_id FK
        BIGINT created_by FK
    }
    chat_room_member {
        BIGINT room_id PK, FK
        BIGINT member_id PK, FK
    }
    chat_message {
        BIGINT id PK
        BIGINT room_id FK
        BIGINT member_id FK
        TEXT body
        DATETIME deleted_at
    }
    content_report {
        BIGINT id PK
        VARCHAR target_type "POST | COMMENT | CHAT_MESSAGE"
        BIGINT target_id "FK 없음"
        BIGINT reporter_id FK
        VARCHAR status
    }
    chat_block {
        BIGINT blocker_id PK, FK
        BIGINT blocked_id PK, FK
    }
```

| 규칙 | 내용 |
| --- | --- |
| 작성자 | 게시글 작성자는 회원 또는 페르소나 중 정확히 하나 (CHECK 제약). 페르소나는 AI임을 표시한다 |
| 집계 수 | 좋아요·댓글·조회 수는 글 테이블에 두고 애플리케이션이 함께 갱신한다. 인기순 기준은 WD-03 (확인 필요) |
| 투표 | 1인 1표. `(post_id, member_id)` PK로 중복 투표를 막는다 |
| 삭제 | 글·댓글·메시지는 `deleted_at`으로 "삭제된 ~입니다" 표시. 메시지 보관 기간 (논의 필요) |
| 신고·차단 | 신고는 대상 종류 + ID로 공통 관리하며 같은 대상 중복 신고 불가. 차단은 자기 자신 불가 |
| 제외 | 대댓글, 안 읽은 메시지 수, 가상 인사담당자 답변은 설계하지 않는다 |

## ④ 후속: 교육공고·기업 통계·전공별 추천

```mermaid
erDiagram
    crawl_source ||--o{ training : "출처"
    job_category |o--o{ training : "분류"
    training ||--o{ training_benefit : "혜택"
    crawl_run_item }o--o| training : "연결"
    crawl_document }o--o| training : "원문"
    company ||--o{ company_stat : "통계"
    job_posting_position |o--o{ company_stat : "직무별"
    job_category ||--o{ major_job_category_map : "전공 연결"

    training {
        BIGINT id PK
        BIGINT crawl_source_id FK
        VARBINARY source_posting_key
        VARCHAR institution
        VARCHAR title
        VARCHAR format "ONLINE | OFFLINE | BLENDED"
        VARCHAR cost_type "GOVERNMENT_FUNDED | FREE | PAID"
        BOOLEAN has_hiring_link
        DATE start_date
        DATE end_date
        DATETIME apply_end_at
        VARCHAR status
    }
    training_benefit {
        BIGINT id PK
        BIGINT training_id FK
        VARCHAR name
    }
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
| 교육공고 수집 | 공고와 같은 수집 흐름을 쓴다. `crawl_run_item`·`crawl_document`는 공고와 교육공고 중 하나에만 연결된다 (CHECK 제약) |
| 교육 즐겨찾기 | 중앙 개인 영역에 저장한다 |
| 기업 통계 | 출처·기준 시점이 있는 값만 저장한다. 지원자 분석 외 통계의 출처는 (논의 필요) |
| 전공별 추천 | 전공 → 직무 분류 조건 필터. 통계 기반·AI 추천으로 표현하지 않는다. 연결 데이터 출처 (논의 필요) |

## 미채택 지원자 분석안

`applicant_stat_contribution`은 실행 DDL에서 제거하고 [별도 제안](proposals/applicant-statistics.md)으로 분리했다. 회원·직무·학교·점수와 연결된 행을 익명 데이터라고 표현하지 않는다. 중앙 개인 원본 저장 결정은 공개 지원자 통계나 학습 재사용의 승인이 아니다.

## 공지사항

WF-ADM-10(필수) 기준이다. SRS WF-REF-03은 공지사항을 제외로 적고 있어 충돌하므로 SRS 수정을 요청한다. 게시·내림 이력은 관리자 감사 로그에 남긴다.

```mermaid
erDiagram
    member ||--o{ notice : "작성(운영자)"

    notice {
        BIGINT id PK
        VARCHAR title
        MEDIUMTEXT body
        BOOLEAN pinned
        DATETIME published_at "NULL=비공개"
        BIGINT created_by FK
    }
```

## ⑤ 제외 범위 (테이블만)

명세서의 제외 범위(WF-REF-01~03)다. 기능을 제공하지 않으므로 테이블 이름·용도·PK·FK만 기록하고 DDL은 작성하지 않는다. 채택하게 되면 범위 변경 후 상세 설계한다.

```mermaid
erDiagram
    tutor ||--o{ tutor_product : "상품"
    tutor ||--o{ tutor_review : "후기"
    member ||--o{ tutor_review : "작성"
    pass_coach ||--o{ pass_coach_review : "후기"
    member ||--o{ pass_coach_review : "작성"
    headhunter ||--o{ job_offer : "제안"
    member ||--o{ job_offer : "받음"
    company ||--o{ company_member : "기업 회원"
    member ||--o| company_member : "계정"
    company_member ||--o{ company_posting_request : "공고 등록 요청"
    company |o--o{ ad_campaign : "광고주"
    member |o--o{ partnership_inquiry : "제휴 문의"

    tutor {
        BIGINT id PK
    }
    tutor_product {
        BIGINT id PK
        BIGINT tutor_id FK
    }
    tutor_review {
        BIGINT id PK
        BIGINT tutor_id FK
        BIGINT member_id FK
    }
    pass_coach {
        BIGINT id PK
    }
    pass_coach_review {
        BIGINT id PK
        BIGINT pass_coach_id FK
        BIGINT member_id FK
    }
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
    first_class_program {
        BIGINT id PK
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
| `tutor`, `tutor_product`, `tutor_review` | 현직자 과외 | 멘토, 상품·가격, 후기 |
| `pass_coach`, `pass_coach_review` | 합격코치 | 코치, 후기 |
| `headhunter`, `job_offer` | 경력기술서의 입사 제안 | 헤드헌터, 회원이 받은 입사 제안 |
| `company_member`, `company_posting_request` | 기업서비스 · 채용공고등록 | 기업 회원 계정, 공고 등록 요청. 공고 공급은 자동 수집이며 이 경로로 대체하지 않는다 (WF-REF-03) |
| `first_class_program` | 취업 퍼스트클래스 | 멘티 모집 프로그램 |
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
    member ||--o{ admin_audit_log : "행위(관리자)"
    member ||--o{ faq : "작성(관리자)"

    admin_audit_log {
        BIGINT id PK
        BIGINT actor_member_id FK
        VARCHAR action "ROLE_GRANT, MEMBER_SUSPEND, RUN_FORCE_STOP 등"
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
| 감사 로그 | 추가 전용. 수정·삭제를 막기 위해 API용 DB 계정에는 INSERT·SELECT 권한만 준다. 보관 기간 (확인 필요, TD-03) |
| 대상 ID | 공개 ID(BIGINT)와 실행 ID(UUID)를 함께 담기 위해 문자열로 저장하고 FK를 두지 않는다 |
| 개인 자료 | `detail_json`에는 공개 필드의 변경 전후만 넣고 개인 본문·사이트 세션·원격 화면 내용은 넣지 않는다 |
| 문의 답변 | `inquiry.answer`·`answered_by`·`answered_at`을 그대로 쓴다. 화면의 접수·처리 중·완료 = `RECEIVED`·`IN_PROGRESS`·`ANSWERED` (WF-ADM-09) |
| 실행 강제 중단 | `application_run.status = CANCELED`, `cancel_source = ADMIN`. 사유·수행자는 감사 로그(`RUN_FORCE_STOP`) (WF-ADM-11) |
