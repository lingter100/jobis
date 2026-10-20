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
        BIGINT crawl_source_id "② 수집"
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
