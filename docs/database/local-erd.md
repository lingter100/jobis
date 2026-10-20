# PC 개인 DB ERD (SQLite)

- 기준: [ADR-0003](../adr/0003-initial-implementation-baseline.md) 3번, [요구사항 명세서 v0.5](../requirements.md) 3.3장, [구현 기준](../requirements-recommendations.md) 2.2·2.4
- DDL과 컬럼 설명: [local-schema.sql](local-schema.sql)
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
