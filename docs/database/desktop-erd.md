# PC 실행 journal ERD (SQLite)

기존 개인 자료 원본 DB를 대체하는 최소 복구 기록 5개 테이블이다. 개인 이력·자소서·지원 원장은 [중앙 개인 ERD](personal-erd.md)와 [실행 ERD](execution-erd.md)로 이동했다.

연결마다 FK를 켜고 모든 TEXT PK에 NOT NULL을 명시한다. 설치 전체에 활성 실행 1개만 허용한다. 계정별 세션은 별도 보호 저장소에 두며 로컬 journal은 실행권을 새로 부여하지 않는다. 제출 의도·미전송 이벤트는 자동 제출 명령이 아니다. [실행 프로토콜](execution-protocol.md)의 복구·만료·삭제 순서를 따른다.

컬럼·제약의 기준은 [desktop-schema.sql](desktop-schema.sql)이다. 그림은 모든 테이블의 컬럼을 표시하되 FK는 해당 묶음 안의 관계만 연결한다. 다른 묶음의 관계와 복합 키 전체는 DDL을 따른다. 개인 관계의 소유권은 `(member_id, id)` 복합 FK로 제한한다.

## 1~5 테이블

```mermaid
erDiagram
    local_run {
        TEXT run_id PK
        INTEGER member_id
        TEXT device_id
        TEXT boot_session_id
        INTEGER lease_generation
        TEXT status
        TEXT last_confirmed_step
        TEXT created_at
        TEXT updated_at
    }
    local_approval {
        TEXT approval_id PK
        INTEGER member_id
        TEXT run_id
        TEXT payload_id
        TEXT content_hash
        TEXT boot_session_id
        TEXT expires_at
        TEXT invalidated_at
        TEXT used_at
        TEXT created_at
    }
    local_run ||--o{ local_approval : "member_id, run_id"
    local_submit_intent {
        TEXT id PK
        INTEGER member_id
        TEXT run_id
        TEXT approval_id
        TEXT server_submission_id
        TEXT click_issued_at
        TEXT result_code
        TEXT created_at
        TEXT updated_at
    }
    local_approval ||--o{ local_submit_intent : "member_id, run_id, approval_id"
    pending_run_event {
        TEXT event_id PK
        INTEGER member_id
        TEXT run_id
        INTEGER event_seq
        INTEGER lease_generation
        TEXT event_type
        TEXT result_code
        TEXT acknowledged_at
        TEXT created_at
    }
    local_run ||--o{ pending_run_event : "member_id, run_id"
    temporary_file {
        TEXT id PK
        INTEGER member_id
        TEXT run_id
        TEXT managed_relative_path
        TEXT content_hash
        TEXT purpose
        INTEGER encrypted
        TEXT expires_at
        TEXT created_at
    }
    local_run ||--o{ temporary_file : "member_id, run_id"
```
