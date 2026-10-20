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
