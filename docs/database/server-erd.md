# 서버 공통 DB ERD (MySQL)

- 기준: [ADR-0005](../adr/0005-mysql-database.md), [요구사항 명세서 v0.5](../requirements.md)
- DDL과 컬럼 설명: [server-schema.sql](server-schema.sql)
- 표기 규칙: [README](README.md)

서버에는 공개 공고·기업·수집 이력, 최소 계정, 문의, 커뮤니티·채팅만 둔다. 개인 이력·자소서·지원 상태는 [PC SQLite](local-erd.md)에 둔다.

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
        DATETIME terms_agreed_at
        DATETIME privacy_agreed_at
        DATETIME deleted_at "탈퇴"
    }
```

- 회원은 `oauth_provider + oauth_subject`로 식별한다. 이메일은 식별에 쓰지 않는다.
- 전화번호·광고 수신 동의는 받지 않는다.

## ① 기업·공고

```mermaid
erDiagram
    company ||--o{ job_posting : "모집"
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
    }
    job_category {
        BIGINT id PK
        VARCHAR name UK
        SMALLINT sort_order
    }
    job_posting {
        BIGINT id PK
        BIGINT company_id FK
        BIGINT crawl_source_id FK "② 수집"
        VARCHAR source_posting_key "출처 공고 ID"
        VARCHAR title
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
| 공고 중복 판단 | `crawl_source_id + source_posting_key`. 출처 공고 ID가 없으면 정규화한 원문 URL을 사용한다 |
| 일정 | UTC로 저장하고 정밀도(`DATETIME`/`DATE`)를 함께 둔다. 시각이 없는 원문을 23:59로 확정하지 않는다 |
| 채용형태 | 직무 단위에 둔다. 공고 단위 값은 직무 값을 모아 계산한다 |
| 미확인 | 원문에서 확인하지 못한 값은 `NULL`로 두고 조건 충족으로 판단하지 않는다 |
| 집계 지표 | 조회·즐겨찾기·작성자 수는 집계 정책이 없어 저장하지 않는다 |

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
| 실패 처리 | URL별 결과를 `crawl_run_item`에 남긴다. 재시도는 `crawl_source.max_retry`까지만 한다. 접근 실패만으로 공고를 마감하지 않는다 |
| 원문 보관 | HTML과 추출 텍스트는 DB, PDF·이미지 바이너리는 서버 디스크에 두고 경로만 저장한다. 보관 위치는 인프라 담당과 협의 (논의 필요) |
| 보정 | `active = TRUE`인 보정 항목은 수집기가 덮어쓰지 않는다. 원문 값이 바뀌면 공고를 `NEEDS_REVIEW`로 둔다 |
| 버전 추적 | PC 자소서는 작성에 사용한 공고 버전을 기록하고, 필요하면 `snapshot`으로 당시 문항을 다시 보여준다 |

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
| AI 한도 | 회원·날짜·작업별 요청 수를 집계해 한도와 비교한다. 본문은 저장하지 않고, 한도 값은 서버 설정으로 둔다. 날짜 기준 시간대 (확인 필요) |
