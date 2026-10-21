# 중앙 실행·승인·제출 ERD (MySQL)

지원 상태와 승인 소비의 원장이다. 자동 지원은 EC2의 runner가 실행하고, runner는 DB 자격증명 없이 API를 통해 이 원장을 읽고 쓴다([ADR-0010](../adr/0010-web-first-server-auto-apply.md), [ADR-0011](../adr/0011-runner-service.md)). [실행 프로토콜](execution-protocol.md)을 함께 구현해야 하며 DDL만으로 사용자 확인·만료·일회 제출이 완성되지 않는다.

`submission_payload`에 전체 실제 입력·첨부 해시·동의·대상/문서 버전을 고정한다. 승인은 사용자가 웹 승인 화면에서 확인한 payload에만 발급하며 계정/지원/실행/payload에 연결한다. 승인에 기기 식별자를 두지 않는다. `UNIQUE(approval_id)`는 한 승인의 중복 제출 원장 생성을 막는다. 수동 기록은 승인 없이 만들되 접수 근거가 없으면 CONFIRMED로 표시하지 않는다.

공고·프로필·파일 원본이 나중에 바뀌어도 제출 사본을 바꾸지 않는다. 같은 지원의 활성 실행은 1개이며, 실행권(`lease_owner`·`lease_generation`·`lease_expires_at`)을 가진 runner의 현재 세대 이벤트만 상태를 바꾼다. 결과 불명은 사이트 확인 전 재실행하지 않는다.

컬럼·제약의 기준은 [execution-schema.sql](execution-schema.sql)이다. 그림은 모든 테이블의 컬럼을 표시하되 FK는 해당 묶음 안의 관계만 연결한다. 다른 묶음의 관계와 복합 키 전체는 DDL을 따른다. 개인 관계의 소유권은 `(member_id, id)` 복합 FK로 제한한다.

## 1~4 테이블

```mermaid
erDiagram
    application_run {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        VARCHAR status
        VARCHAR current_step
        VARCHAR wait_reason
        VARCHAR last_confirmed_step
        VARCHAR lease_owner "runner 식별자"
        BIGINT lease_generation
        DATETIME lease_expires_at
        BIGINT last_event_seq
        VARCHAR error_code
        DATETIME started_at
        DATETIME ended_at
        DATETIME created_at
        DATETIME updated_at
        CHAR active_application
    }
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
        CHAR payload_id
        DATETIME approved_at
        DATETIME expires_at
        DATETIME used_at
        VARCHAR invalidated_reason
        DATETIME created_at
        DATETIME updated_at
    }
    application_run ||--o{ submission_approval : "member_id, application_id, run_id"
    submission_payload ||--o{ submission_approval : "member_id, application_id, payload_id"
```

## 5~7 테이블

```mermaid
erDiagram
    submission_record {
        CHAR id PK
        BIGINT member_id
        CHAR application_id
        CHAR run_id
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
