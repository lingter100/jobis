# 중앙 실행·승인·제출 ERD (MySQL)

지원 상태와 승인 소비의 원장이다. [실행 프로토콜](execution-protocol.md)을 함께 구현해야 하며 DDL만으로 사용자 확인·만료·기기 인증·일회 클릭이 완성되지 않는다.

`submission_payload`에 전체 실제 입력·첨부 해시·동의·대상/문서 버전을 고정한다. 승인·제출은 같은 계정/지원/실행/기기/payload에 연결한다. `UNIQUE(approval_id)`는 한 승인의 중복 제출 원장 생성을 막는다. 수동 기록은 승인 없이 만들되 접수 근거가 없으면 CONFIRMED로 표시하지 않는다.

공고·프로필·파일 원본이 나중에 바뀌어도 제출 사본을 바꾸지 않는다. 두 PC의 활성 지원과 실행권 세대를 검사하고 결과 불명은 사이트 확인 전 재실행하지 않는다.

컬럼·제약의 기준은 [execution-schema.sql](execution-schema.sql)이다. 그림은 모든 테이블의 컬럼을 표시하되 FK는 해당 묶음 안의 관계만 연결한다. 다른 묶음의 관계와 복합 키 전체는 DDL을 따른다. 개인 관계의 소유권은 `(member_id, id)` 복합 FK로 제한한다.

## 1~5 테이블

```mermaid
erDiagram
    execution_device {
        CHAR id PK
        BIGINT member_id
        CHAR installation_id
        VARCHAR display_name
        DATETIME revoked_at
        DATETIME created_at
    }
    application_run {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        CHAR device_id
        VARCHAR status
        VARCHAR current_step
        VARCHAR wait_reason
        VARCHAR last_confirmed_step
        BIGINT lease_generation
        DATETIME lease_expires_at
        BIGINT last_event_seq
        VARCHAR error_code
        DATETIME started_at
        DATETIME ended_at
        DATETIME created_at
        DATETIME updated_at
        CHAR active_application
        CHAR active_device
    }
    execution_device ||--o{ application_run : "member_id, device_id"
    application_field_input {
        CHAR id PK
        BIGINT member_id
        CHAR run_id
        VARCHAR field_key
        VARCHAR field_label
        VARCHAR value_source
        VARCHAR status
        TEXT note
        DATETIME created_at
    }
    application_run ||--o{ application_field_input : "member_id, run_id"
    submission_payload {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        INT schema_version
        VARCHAR capture_basis
        JSON payload_json
        CHAR content_hash
        DATETIME created_at
    }
    submission_approval {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        CHAR run_id
        CHAR device_id
        CHAR payload_id
        DATETIME approved_at
        DATETIME expires_at
        DATETIME used_at
        VARCHAR invalidated_reason
        DATETIME created_at
        DATETIME updated_at
    }
    application_run ||--o{ submission_approval : "member_id, application_id, run_id, device_id"
    submission_payload ||--o{ submission_approval : "member_id, application_id, payload_id"
```

## 6~8 테이블

```mermaid
erDiagram
    submission_record {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        CHAR run_id
        CHAR device_id
        CHAR payload_id
        CHAR approval_id
        VARCHAR submit_method
        CHAR idempotency_key
        DATETIME submitted_at
        VARCHAR result
        VARCHAR evidence_type
        VARCHAR receipt_no
        VARCHAR evidence_storage_key
        CHAR evidence_hash
        DATETIME evidence_verified_at
        DATETIME created_at
        DATETIME updated_at
    }
    submission_file {
        CHAR id PK
        BIGINT member_id
        CHAR submission_id
        CHAR source_file_id
        VARCHAR site_field_key
        VARCHAR display_name
        VARCHAR storage_copy_key
        CHAR content_hash
        DATETIME created_at
    }
    submission_record ||--o{ submission_file : "member_id, submission_id"
    application_run_event {
        CHAR id PK
        BIGINT member_id
        CHAR run_id
        BIGINT event_seq
        BIGINT lease_generation
        VARCHAR event_type
        VARCHAR result_code
        DATETIME created_at
    }
```
