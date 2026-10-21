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
        DATETIME queued_at "대기 순서"
        VARCHAR cancel_source "USER | ADMIN | SYSTEM"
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
        BIGINT active_member "사용자당 활성 1개"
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

## 8~10 테이블: 자동 지원 동의·사이트 세션·차단 기록

```mermaid
erDiagram
    auto_apply_consent {
        CHAR id PK
        BIGINT member_id
        VARCHAR consent_version
        DATETIME agreed_at
        DATETIME withdrawn_at
        BIGINT active_member "유효 동의 1건"
    }
    site_session {
        CHAR id PK
        BIGINT member_id
        VARCHAR site_key "apply_site"
        VARCHAR status "ACTIVE | EXPIRED | REVOKED"
        DATETIME last_used_at
        DATETIME expires_at "마지막 사용 + 30일"
        DATETIME revoked_at
        VARCHAR revoke_reason
        VARCHAR active_site "회원·사이트당 ACTIVE 1개"
    }
    site_block_event {
        CHAR id PK
        BIGINT member_id
        CHAR run_id
        VARCHAR site_key
        VARCHAR block_type "IP_BLOCKED | BOT_DETECTED | ABNORMAL_RESPONSE"
        DATETIME detected_at
    }
```

`site_session.site_key`, `site_block_event.site_key`는 공통 스키마의 `apply_site`, `application_run.lease_owner`는 `runner_instance`를 참조한다([공통 ERD ⑥](server-erd.md)).

## 실행 대기열

| 규칙 | 내용 |
| --- | --- |
| 등록 | 사용자가 자동 지원을 요청하면 `application_run`을 `QUEUED`로 만들고 `queued_at`을 기록한다 |
| 사용자당 1개 | `QUEUED`~`NEEDS_CHECK`인 실행이 있으면 같은 사용자의 새 요청은 `active_member` UNIQUE로 거부한다 |
| 배정 | API가 `queued_at` 순으로 꺼내 ONLINE runner에 실행권(`lease_owner`·`lease_generation`·`lease_expires_at`)을 준다. 서버 전체 동시 실행은 ONLINE runner의 `max_concurrency` 합과 서버 설정 중 작은 값까지 |
| 강제 중단 | 관리자 강제 중단은 `CANCELED` + `cancel_source = ADMIN`. 사유와 수행자는 관리자 감사 로그에 남긴다 |
| 동의 | 유효한 `auto_apply_consent`가 없으면 대기열에 넣지 않는다 (WF-AUTO-17) |

## 사이트 세션 보관 (저장 매체 결정)

결정 기록: [ADR-0012](../adr/0012-site-session-storage.md)

| 구분 | 위치 | 내용 |
| --- | --- | --- |
| 세션 본문 | runner 전용 암호화 보관소: EC2 볼륨의 사용자·사이트별 파일 | 쿠키·저장소 상태. 비밀번호는 저장하지 않는다. 암호화 키는 runner만 보유한다 |
| 메타데이터 | 중앙 MySQL `site_session` | 사이트별 연결 상태·마지막 사용·만료·해제. 세션 내용·파일 경로·키는 두지 않는다 |

MySQL에 세션 본문을 두지 않는 이유: runner는 DB 자격증명이 없고(ADR-0011 2번) 세션을 API로 전달하지 않는다(ADR-0011 3번, ADR-0010 4번). 본문을 MySQL에 저장하려면 API를 거쳐야 해서 이 원칙과 충돌한다.

| 사건 | 처리 |
| --- | --- |
| 원격 화면 로그인 성공 | runner가 세션을 암호화 저장하고 API에 `ACTIVE` 메타데이터를 보고한다 |
| 재사용 | runner가 세션을 불러오고 `last_used_at`·`expires_at`을 갱신한다 |
| 사이트에서 만료 | `EXPIRED`로 바꾸고 원격 화면 재로그인을 요청한다 |
| 30일 미사용 | runner 정리 작업이 파일을 지우고 보고하면 API가 `REVOKED`(`IDLE_30D`)로 바꾼다 |
| 연결 해제·탈퇴 | API가 `REVOKED`(`USER_DISCONNECT`·`WITHDRAWAL`)로 바꾸고 runner에 즉시 삭제를 지시한다 |

원격 화면은 API가 발급한 서명된 단기 토큰으로 연다. 토큰은 테이블에 저장하지 않고, 실행이 사용자 처리 대기 상태이며 실행권 세대가 같을 때만 유효하다 (확인 필요).
