# PC 개인 DB ERD (SQLite)

- 기준: [ADR-0003](../adr/0003-initial-implementation-baseline.md) 3번, [요구사항 명세서 v0.5](../requirements.md) 3.3장, [구현 기준](../requirements-recommendations.md) 2.2·2.4
- DDL과 컬럼 설명: [desktop-schema.sql](desktop-schema.sql)
- 표기 규칙: [README](README.md)
- 데스크톱 담당 검토 (확인 필요)

이력·경험·첨부·관심 조건·즐겨찾기·자소서·지원 상태·승인 기록·알림의 원본은 사용자 PC에 둔다. DB 파일은 Jobis 계정마다 따로 둔다.

## ① 이력

```mermaid
erDiagram
    profile {
        INTEGER id PK "항상 1"
        TEXT name
        TEXT birth_date
        TEXT email
        TEXT phone
        TEXT address
        TEXT career_type "NEW | EXPERIENCED | BOTH"
        INTEGER total_career_years "20=20년 이상"
    }
    education {
        TEXT id PK "UUID"
        TEXT level "ELEMENTARY ~ DOCTOR"
        TEXT school_name
        TEXT major
        TEXT graduation_status
        TEXT admission_ym
        TEXT graduation_ym
        REAL gpa
        REAL gpa_scale "4.0 | 4.3 | 4.5"
    }
    career ||--o{ career_job_category : "직무"
    career {
        TEXT id PK "UUID"
        TEXT company_name
        TEXT department
        TEXT job_title
        TEXT duties
        TEXT start_ym
        TEXT end_ym "NULL=재직 중"
    }
    career_job_category {
        TEXT career_id PK, FK
        INTEGER job_category_id PK "서버 ID"
        TEXT job_category_name "복사본"
    }
    certificate {
        TEXT id PK
        TEXT name
        TEXT issuer
        TEXT acquired_date
        TEXT certificate_number
    }
    language_score {
        TEXT id PK
        TEXT test_name
        TEXT score "점수 또는 등급"
        TEXT test_date
        TEXT registration_number
    }
    link {
        TEXT id PK
        TEXT label
        TEXT url
        INTEGER sort_order
    }
    interest_job_category {
        INTEGER job_category_id PK "서버 ID"
        TEXT job_category_name
    }
    interest_company {
        TEXT id PK
        TEXT company_name UK
        INTEGER company_id "서버 ID, NULL 허용"
    }
```

| 규칙 | 내용 |
| --- | --- |
| 1행 테이블 | `profile`은 `id = 1` 한 줄만 둔다 |
| 서버 참조 | 직무 분류·기업은 서버 ID를 FK 없이 저장하고 이름을 복사해 둔다 |
| 미입력 | 값이 없으면 자동 입력 때 사용자에게 묻고 추정해서 채우지 않는다 |
| 민감 정보 | 병역·보훈·장애 여부는 저장하지 않는다 (논의 필요) |
| 화면 변경 | 학력·경력이 여러 건이 되어, 현재 "최종학력 1건" 입력 화면은 이후 수정이 필요하다 |

## ② 경험·파일

```mermaid
erDiagram
    attachment_file ||--o{ file_extraction : "추출(2단계)"
    attachment_file |o--o{ experience : "추출 원본"
    experience ||--o{ experience_skill : "기술"

    attachment_file {
        TEXT id PK
        TEXT file_type "RESUME | PORTFOLIO | PROOF | OTHER"
        TEXT display_name
        TEXT original_path "안내용"
        TEXT stored_path "앱 관리 사본"
        TEXT mime_type
        INTEGER size_bytes
        TEXT content_hash "SHA-256"
        TEXT deleted_at "휴지통"
    }
    file_extraction {
        TEXT id PK
        TEXT file_id FK
        TEXT status "PENDING | DONE | FAILED | UNSUPPORTED"
        TEXT result_json
        TEXT confirmed_at "NULL=미확인"
    }
    experience {
        TEXT id PK
        TEXT title
        TEXT start_ym
        TEXT end_ym
        TEXT role
        TEXT action
        TEXT result
        TEXT source "MANUAL | EXTRACTED"
        TEXT source_file_id FK
        TEXT deleted_at "휴지통"
    }
    experience_skill {
        TEXT experience_id PK, FK
        TEXT name PK
    }
```

| 규칙 | 내용 |
| --- | --- |
| 파일 사본 | 앱 관리 폴더의 사본을 사용한다. 원본 이동·삭제와 무관하게 동작한다 |
| 내용 변경 감지 | `content_hash`로 판단한다. 경로가 같아도 내용이 바뀌면 이전 승인을 무효로 한다 (WF-AUTO-14) |
| 파일 교체 | 행은 현재 파일만 가리킨다. 제출 당시 파일은 지원 도메인의 제출 기록이 따로 보관한다 |
| 추출 | 2단계 추출 결과는 `file_extraction`에 두고, 사용자가 확인한 뒤에만 경험·이력에 반영한다. 기존 이력을 덮어쓰지 않는다 |
| 추출 출처 | 추출로 만든 경험은 `source = EXTRACTED`와 원본 파일을 함께 기록한다 (CHECK 제약) |
| 자동 읽기 한도 | PDF·PNG·JPEG, 파일당 10MiB, PDF 20페이지. 지원 사이트 첨부 규격은 V-01 |

## ③ 즐겨찾기·자소서

```mermaid
erDiagram
    cover_letter ||--|{ cover_letter_item : "문항"
    cover_letter ||--o{ cover_letter_version : "버전"
    cover_letter_item ||--o{ cover_letter_item_experience : "선택 경험"
    experience ||--o{ cover_letter_item_experience : "재사용"
    cover_letter ||--o{ cover_letter_ai_request : "AI 요청"
    cover_letter_item ||--o{ cover_letter_ai_request : "대상 문항"

    job_posting_bookmark {
        INTEGER job_posting_id PK "서버 ID"
        TEXT company_name "복사본"
        TEXT title "복사본"
    }
    training_bookmark {
        INTEGER training_id PK "서버 ID"
        TEXT institution
        TEXT title
    }
    cover_letter {
        TEXT id PK
        TEXT title
        TEXT origin "MANUAL | AI_DRAFT"
        TEXT writing_status "WRITING | COMPLETED"
        INTEGER job_posting_id "서버 ID"
        INTEGER job_posting_version
        INTEGER position_id "서버 ID"
        TEXT company_name "복사본"
        TEXT position_name "복사본"
        TEXT deadline_at "복사본"
        TEXT deleted_at "휴지통"
    }
    cover_letter_item {
        TEXT id PK
        TEXT cover_letter_id FK
        INTEGER sort_order
        TEXT question
        TEXT answer
        INTEGER question_id "서버 ID"
        INTEGER limit_value
        TEXT limit_unit "CHAR | BYTE"
        INTEGER revision
    }
    cover_letter_version {
        TEXT id PK
        TEXT cover_letter_id FK
        INTEGER version_no
        TEXT reason "MANUAL_SAVE | AI_APPLY | SUBMISSION_PREP | RESTORE"
        TEXT snapshot_json
    }
    cover_letter_item_experience {
        TEXT item_id PK, FK
        TEXT experience_id PK, FK
    }
    cover_letter_ai_request {
        TEXT id PK
        TEXT item_id FK
        TEXT request_type "DRAFT | REVISION"
        INTEGER item_revision
        TEXT status "PENDING | DONE | FAILED | CANCELED"
        TEXT result_text
        TEXT applied_at
    }
```

| 규칙 | 내용 |
| --- | --- |
| 즐겨찾기 | 기업명·제목만 복사한다. 마감일 등 바뀌는 값은 온라인일 때 서버 값을 쓴다 |
| 상태 분리 | 자소서는 작성 상태만 가진다. 제출·전형 결과는 지원 도메인에 두고 보드에서 합쳐 보여준다 |
| 저장·버전 | 1초 자동 저장은 버전을 만들지 않는다. 수동 저장·AI 반영·제출 준비·복원 때 문서 단위 스냅샷을 남긴다 |
| 공고 변경 | 공고에서 가져온 문항은 복사본이다. 공고가 바뀌어도 자동으로 덮어쓰지 않으며, `job_posting_version`으로 당시 공고를 찾는다 |
| AI 응답 보호 | 응답 도착 시 문항 `revision`이 요청 당시와 다르면 자동 반영하지 않고 제안으로만 보여준다 |
| 검색 | 처음에는 `LIKE`로 검색하고, 느려지면 FTS5를 검토한다 (확인 필요) |

## ④ 지원·승인·제출

```mermaid
erDiagram
    cover_letter |o--o{ application : "사용 자소서"
    application ||--o{ application_attachment : "첨부"
    attachment_file ||--o{ application_attachment : "파일"
    application ||--o{ application_status_history : "접수 상태 이력"
    application ||--o{ application_stage_result : "채용 진행 결과"
    application ||--o{ application_run : "실행"
    application_run ||--o{ application_field_input : "항목별 결과"
    application ||--o{ submission_approval : "승인"
    application ||--o{ submission_record : "제출 기록"
    submission_approval |o--o| submission_record : "사용"
    submission_record ||--o{ submission_file : "제출 파일 사본"

    application {
        TEXT id PK
        INTEGER job_posting_id "서버 ID"
        INTEGER job_posting_version
        INTEGER position_id "서버 ID"
        INTEGER attempt_no "재지원 회차"
        TEXT cover_letter_id FK
        TEXT submit_method "AUTO | MANUAL"
        TEXT process_status "저장·접수 상태(사이트 근거)"
        TEXT user_apply_status "APPLIED | NOT_SUBMITTED"
    }
    application_attachment {
        TEXT application_id PK, FK
        TEXT file_id PK, FK
        TEXT site_field_label
    }
    application_status_history {
        TEXT id PK
        TEXT application_id FK
        TEXT from_status
        TEXT to_status
        TEXT source "SITE_VERIFIED | SYSTEM"
    }
    application_stage_result {
        TEXT id PK
        TEXT application_id FK
        TEXT stage "DOCUMENT | FIRST | SECOND | FINAL"
        TEXT result "PASS | FAIL"
    }
    application_run {
        TEXT id PK
        TEXT application_id FK
        TEXT status "실행 상태"
        TEXT current_step
        TEXT wait_reason
        TEXT last_confirmed_step "복구 기준"
    }
    application_field_input {
        TEXT id PK
        TEXT run_id FK
        TEXT field_label
        TEXT value_source "값 자체는 저장 안 함"
        TEXT status "FILLED | NEEDS_USER | UNSUPPORTED"
    }
    submission_approval {
        TEXT id PK
        TEXT application_id FK
        TEXT cover_letter_version_id "FK 없음"
        TEXT content_hash
        TEXT consent_json
        TEXT expires_at "+10분"
        TEXT used_at "1회 사용"
        TEXT invalidated_reason
    }
    submission_record {
        TEXT id PK
        TEXT application_id FK
        TEXT approval_id FK "직접 제출이면 NULL"
        TEXT result "CONFIRMED | NEEDS_CHECK | FAILED"
        TEXT evidence_type
        TEXT receipt_no
        TEXT evidence_file_path
        TEXT cover_letter_snapshot_json
    }
    submission_file {
        TEXT id PK
        TEXT submission_id FK
        TEXT source_file_id "FK 없음"
        TEXT stored_copy_path
        TEXT content_hash
    }
```

| 규칙 | 내용 |
| --- | --- |
| 상태 세 축 | 시스템 설계서 6.1을 따른다. 실행(`application_run.status`), 저장·접수(`application.process_status`, 사이트 근거로만 변경), 채용 진행(`user_apply_status`·`application_stage_result`, 항상 사용자 입력) |
| 보드 계산 | 지원 없음 → 작성 중, `SUBMITTED_CONFIRMED` 또는 `user_apply_status = APPLIED` → 제출 완료(접수 확인과 사용자 기록을 구분 표시), `NOT_SUBMITTED` → 미제출, 이후는 가장 늦은 전형 결과 |
| 재지원 | 같은 공고·직무도 `attempt_no`로 별도 건을 만든다 |
| 동시 실행 | `RUNNING`·`WAITING_USER` 실행은 PC 전체에서 1건만 (부분 UNIQUE 인덱스) |
| 입력 항목 | 항목별 결과를 남기고 값 자체는 저장하지 않는다. `NEEDS_USER`·`UNSUPPORTED`가 남으면 성공으로 넘기지 않는다 |
| 승인 | 1회 사용, 10분 만료, 내용·대상 변경과 앱 재실행 시 무효. 제출 직전에 `content_hash`를 다시 계산해 비교한다 |
| 접수 확인 | `CONFIRMED`는 접수 근거(`evidence_type`)가 있어야 한다 (CHECK 제약). 결과가 불명확하면 `NEEDS_CHECK`로 두고 재제출하지 않는다 |
| 직접 제출 | 사용자는 `user_apply_status = APPLIED`로 기록한다. 접수 근거를 확인하기 전까지 `process_status`는 바뀌지 않는다 |
| 실행 중단 | `CANCELED`는 사용자 취소로 재개할 수 없고, `PAUSED`는 재개할 수 있다. 중단 후 새 브라우저 조작을 시작하지 않는다 |
| 당시 기록 보존 | 승인·제출 기록은 자소서·파일을 FK 없이 참조하고 스냅샷·사본을 따로 둔다. 원본을 수정·삭제해도 바뀌지 않는다 |

## ⑤ 알림·경력기술서

```mermaid
erDiagram
    career_profile ||--o{ career_profile_ai_request : "AI 요청"

    notification {
        TEXT id PK
        TEXT category "RECOMMENDED_POSTING | INTEREST_COMPANY | COVER_LETTER_DEADLINE | APPLICATION_RESULT"
        TEXT message
        TEXT detail
        TEXT target_type "JOB_POSTING | COVER_LETTER | APPLICATION"
        TEXT target_id "FK 없음"
        TEXT dedup_key UK
        TEXT read_at
    }
    app_state {
        TEXT key PK
        TEXT value
    }
    career_profile {
        TEXT id PK
        TEXT title
        TEXT content_json "7개 영역, source USER | AI"
        TEXT deleted_at "휴지통"
    }
    career_profile_ai_request {
        TEXT id PK
        TEXT profile_id FK
        TEXT section
        TEXT status
        TEXT result_text
        TEXT applied_at
    }
```

| 규칙 | 내용 |
| --- | --- |
| 앱 내 알림 | 외부 발송 없이 앱 안에서만 보여준다. 꺼져 있던 동안의 알림은 다음 실행 때 `notification_last_checked_at` 이후를 확인해 만든다 |
| 중복 방지 | `dedup_key` UNIQUE로 같은 알림을 다시 만들지 않는다 |
| 이동 대상 | 대상 ID는 FK 없이 두고, 누를 때 대상이 없거나 마감됐으면 이유를 안내한다 |
| 경력기술서 | 이력을 불러와 복사한 뒤 편집한다. 여러 개 만들 수 있다 |
| AI 구분 | `content_json`의 값마다 `source`(USER/AI)를 둔다. AI 결과는 확인 후에만 반영한다 |
| PDF | 사용자가 고른 위치에 저장하고 경로는 남기지 않는다 |
