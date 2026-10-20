# 중앙 개인 자료 ERD (MySQL)

[ADR-0007](../adr/0007-central-storage-and-pc-execution.md)에 따라 기존 PC 개인 자료 27개 테이블을 중앙으로 옮긴 설계다. 실제 사용자 DB를 이관한 것이 아니다. 이력·경험·문서·버전·파일 메타데이터·지원·알림을 소유 계정별로 관리한다.

파일은 비공개 저장소에, 해시·객체 키·소유자는 DB에 둔다. 추출 경험은 원본 파일 삭제 후에도 출처 해시와 확정 내용을 유지한다. `experience.result`는 자유 서술문이다. 공개 공고/직무 ID는 삭제·재수집 후에도 당시 기록을 보존하기 위해 일부 FK 없이 보관하며 API가 최초 연결의 유효 관계를 검증하고 당시 버전·표시 값을 복사한다. 이는 개인 부모/자식의 소유권 FK와 구분한다.

전체 삭제·백업·가져오기와 동시 수정 규칙은 [자료 수명과 보안](security-and-lifecycle.md)을 따른다. 후속 `training_bookmark`는 첫 출시 필수가 아니다.

컬럼·제약의 기준은 [personal-schema.sql](personal-schema.sql)이다. 그림은 모든 테이블의 컬럼을 표시하되 FK는 해당 묶음 안의 관계만 연결한다. 다른 묶음의 관계와 복합 키 전체는 DDL을 따른다. 개인 관계의 소유권은 `(member_id, id)` 복합 FK로 제한한다.

## 1~5 테이블

```mermaid
erDiagram
    profile {
        CHAR id PK
        BIGINT member_id
        VARCHAR name
        DATE birth_date
        TEXT email
        TEXT phone
        TEXT address
        VARCHAR career_type
        INT total_career_years
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    education {
        CHAR id PK
        BIGINT member_id
        VARCHAR level
        VARCHAR school_name
        TEXT major
        VARCHAR graduation_status
        DATE admission_ym
        DATE graduation_ym
        DECIMAL gpa
        DECIMAL gpa_scale
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    career {
        CHAR id PK
        BIGINT member_id
        VARCHAR company_name
        TEXT department
        TEXT job_title
        TEXT duties
        DATE start_ym
        DATE end_ym
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    career_job_category {
        BIGINT member_id
        CHAR career_id
        BIGINT job_category_id
        VARCHAR job_category_name
        DATETIME created_at
    }
    career ||--o{ career_job_category : "member_id, career_id"
    certificate {
        CHAR id PK
        BIGINT member_id
        VARCHAR name
        TEXT issuer
        DATE acquired_date
        TEXT certificate_number
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
```

## 6~10 테이블

```mermaid
erDiagram
    language_score {
        CHAR id PK
        BIGINT member_id
        TEXT test_name
        TEXT score
        DATE test_date
        TEXT registration_number
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    link {
        CHAR id PK
        BIGINT member_id
        TEXT label
        TEXT url
        INT sort_order
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    interest_job_category {
        BIGINT job_category_id
        BIGINT member_id
        VARCHAR job_category_name
        DATETIME created_at
    }
    interest_company {
        CHAR id PK
        BIGINT member_id
        VARCHAR company_name
        BIGINT company_id
        DATETIME created_at
    }
    attachment_file {
        CHAR id PK
        BIGINT member_id
        VARCHAR file_type
        TEXT display_name
        TEXT storage_key
        TEXT mime_type
        INT size_bytes
        CHAR content_hash
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
        VARCHAR upload_status
        DATETIME deleted_at
    }
```

## 11~15 테이블

```mermaid
erDiagram
    file_extraction {
        CHAR id PK
        BIGINT member_id
        CHAR file_id
        VARCHAR status
        JSON result_json
        TEXT error_message
        DATETIME confirmed_at
        DATETIME created_at
        CHAR file_content_hash
        DATETIME updated_at
        BIGINT revision
    }
    experience {
        CHAR id PK
        BIGINT member_id
        VARCHAR title
        DATE start_ym
        DATE end_ym
        TEXT role
        TEXT action
        TEXT result
        VARCHAR source
        CHAR source_file_id
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
        DATETIME deleted_at
        CHAR source_file_hash
        VARCHAR source_file_name
    }
    experience_skill {
        BIGINT member_id
        CHAR experience_id
        VARCHAR name
        DATETIME created_at
    }
    experience ||--o{ experience_skill : "member_id, experience_id"
    job_posting_bookmark {
        BIGINT job_posting_id
        BIGINT member_id
        VARCHAR company_name
        VARCHAR title
        DATETIME created_at
    }
    training_bookmark {
        BIGINT training_id
        BIGINT member_id
        TEXT institution
        VARCHAR title
        DATETIME created_at
    }
```

## 16~20 테이블

```mermaid
erDiagram
    cover_letter {
        CHAR id PK
        BIGINT member_id
        VARCHAR title
        VARCHAR origin
        VARCHAR writing_status
        BIGINT job_posting_id
        INT job_posting_version
        BIGINT position_id
        VARCHAR company_name
        TEXT position_name
        DATETIME deadline_at
        VARCHAR deadline_precision
        DATETIME created_at
        DATETIME updated_at
        DATETIME deleted_at
        BIGINT revision
    }
    cover_letter_item {
        CHAR id PK
        BIGINT member_id
        CHAR cover_letter_id
        INT sort_order
        TEXT question
        TEXT answer
        BIGINT question_id
        INT limit_value
        VARCHAR limit_unit
        INT includes_whitespace
        INT revision
        DATETIME created_at
        DATETIME updated_at
    }
    cover_letter ||--o{ cover_letter_item : "member_id, cover_letter_id"
    cover_letter_version {
        CHAR id PK
        BIGINT member_id
        CHAR cover_letter_id
        INT version_no
        VARCHAR reason
        JSON snapshot_json
        DATETIME created_at
    }
    cover_letter ||--o{ cover_letter_version : "member_id, cover_letter_id"
    cover_letter_item_experience {
        BIGINT member_id
        CHAR item_id
        CHAR experience_id
        DATETIME created_at
    }
    cover_letter_item ||--o{ cover_letter_item_experience : "member_id, item_id"
    cover_letter_ai_request {
        CHAR id PK
        BIGINT member_id
        CHAR cover_letter_id
        CHAR item_id
        VARCHAR request_type
        INT item_revision
        VARCHAR status
        TEXT result_text
        TEXT error_message
        DATETIME applied_at
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    cover_letter ||--o{ cover_letter_ai_request : "member_id, cover_letter_id"
    cover_letter_item ||--o{ cover_letter_ai_request : "member_id, cover_letter_id, item_id"
```

## 21~25 테이블

```mermaid
erDiagram
    application {
        CHAR id PK
        BIGINT member_id
        BIGINT job_posting_id
        INT job_posting_version
        BIGINT position_id
        INT attempt_no
        VARCHAR company_name
        TEXT position_name
        TEXT apply_url
        CHAR cover_letter_id
        VARCHAR submit_method
        VARCHAR process_status
        VARCHAR user_apply_status
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    application_attachment {
        BIGINT member_id
        CHAR application_id
        CHAR file_id
        VARCHAR site_field_key
        TEXT site_field_label
        DATETIME created_at
    }
    application ||--o{ application_attachment : "member_id, application_id"
    application_status_history {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        VARCHAR from_status
        VARCHAR to_status
        VARCHAR source
        TEXT evidence_note
        DATETIME created_at
    }
    application ||--o{ application_status_history : "member_id, application_id"
    application_stage_result {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        VARCHAR stage
        VARCHAR result
        DATETIME recorded_at
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
    }
    application ||--o{ application_stage_result : "member_id, application_id"
    notification {
        CHAR id PK
        BIGINT member_id
        VARCHAR category
        TEXT message
        TEXT detail
        VARCHAR target_type
        TEXT target_id
        VARCHAR dedup_key
        DATETIME read_at
        DATETIME created_at
    }
```

## 26~27 테이블

```mermaid
erDiagram
    career_profile {
        CHAR id PK
        BIGINT member_id
        VARCHAR title
        JSON content_json
        DATETIME created_at
        DATETIME updated_at
        BIGINT revision
        DATETIME deleted_at
    }
    career_profile_ai_request {
        CHAR id PK
        BIGINT member_id
        CHAR profile_id
        VARCHAR section
        VARCHAR status
        TEXT result_text
        TEXT error_message
        DATETIME applied_at
        DATETIME created_at
        BIGINT profile_revision
        DATETIME updated_at
        BIGINT revision
    }
    career_profile ||--o{ career_profile_ai_request : "member_id, profile_id"
```
