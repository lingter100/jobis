-- =====================================================================
-- Jobis PC 개인 DB 스키마 (SQLite)
--
-- 기준: ADR-0003 3번(계정별 SQLite + 앱 관리 파일 사본), 요구사항 명세서 v0.5 3.3장,
--       구현 기준과 팀 결정 사항 2.2·2.4
-- 담당: 데스크톱 개인 자료. 데스크톱 담당 검토 (확인 필요)
--
-- 공통 규칙
--  - DB 파일은 Jobis 계정마다 따로 둔다. 파일 자체가 한 사람의 것이므로 member_id 컬럼을 두지 않는다.
--  - PK는 애플리케이션이 만든 UUID 문자열(TEXT)이다. 백업을 새 보관함으로 가져올 때 ID가 충돌하지 않는다.
--    단, 1행만 두는 profile은 INTEGER 1로 고정한다.
--  - 시간은 TEXT, ISO-8601 UTC 형식으로 저장한다. 예: 2026-10-20T04:00:00Z
--    연월은 그달 1일의 날짜로 저장한다. 예: 2026-03-01
--  - 참/거짓은 INTEGER 0 | 1, 상태 값은 TEXT + CHECK 제약으로 검사한다.
--  - 서버의 공고·직무·문항·직무 분류는 서버 ID를 FK 없이 저장하고, 화면에 필요한 값은 작성 당시 값을 복사해 둔다.
--    서버 데이터가 바뀌거나 내려가도, 오프라인이어도 개인 기록을 볼 수 있어야 한다 (WF-NFR-04, WF-TRACK-02).
--  - SQLite는 FK 검사가 기본으로 꺼져 있다. 앱은 연결할 때마다 PRAGMA foreign_keys = ON; 을 실행한다.
--  - 스키마 버전은 PRAGMA user_version 으로 관리하고 백업에 함께 기록한다.
--  - STRICT 테이블은 쓰지 않는다. Electron용 SQLite 패키지 버전 확인 후 도입 여부를 정한다 (확인 필요, V-04).
--  - 개인 정보 암호화 방식(DB 파일 전체 또는 컬럼별)은 V-04에서 정한다 (확인 필요). 이 문서는 평문 기준이다.
--  - 휴지통(7일 보관)은 deleted_at으로 표시한다. 대상: cover_letter, experience, attachment_file, career_profile
-- =====================================================================


-- =====================================================================
-- ① 이력
-- WF-ACC-04~07, WF-DATA-01
-- =====================================================================

-- 기본 정보. 한 파일에 1행만 둔다.
-- 값이 없는 항목은 지원서 자동 입력 때 사용자에게 묻고, 추정해서 채우지 않는다 (WF-AUTO-04).
-- 병역·보훈·장애 여부는 저장하지 않는다. 자동 입력 때 사용자 확인 항목으로 받는다 (논의 필요, V-01 이후).
CREATE TABLE profile (
  id                  INTEGER PRIMARY KEY CHECK (id = 1),  -- 항상 1
  name                TEXT,                                 -- 이름
  birth_date          TEXT,                                 -- 생년월일 (YYYY-MM-DD)
  email               TEXT,                                 -- 지원서용 이메일. Jobis 로그인 이메일과 다를 수 있다
  phone               TEXT,                                 -- 휴대전화. 숫자만 저장 (예: 01012345678)
  address             TEXT,                                 -- 주소
  career_type         TEXT CHECK (career_type IN ('NEW', 'EXPERIENCED', 'BOTH')),
                                                            -- 신입 | 경력 | 경력이지만 신입도 지원. NULL이면 미입력
  total_career_years  INTEGER CHECK (total_career_years BETWEEN 1 AND 20),
                                                            -- 총 경력 연차. 20은 "20년 이상". career_type이 NEW면 NULL
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

-- 학력. 여러 건 등록한다.
CREATE TABLE education (
  id                 TEXT PRIMARY KEY,                      -- UUID
  level              TEXT NOT NULL CHECK (level IN ('ELEMENTARY', 'MIDDLE', 'HIGH', 'COLLEGE', 'UNIVERSITY', 'MASTER', 'DOCTOR')),
                                                            -- 초등학교 | 중학교 | 고등학교 | 전문대(2·3년제) | 대학교 | 석사 | 박사
  school_name        TEXT NOT NULL,                         -- 학교명
  major              TEXT,                                  -- 전공. 고등학교 이하는 NULL
  graduation_status  TEXT NOT NULL CHECK (graduation_status IN ('GRADUATED', 'ENROLLED', 'ON_LEAVE', 'DROPPED_OUT', 'EXPECTED')),
                                                            -- 졸업 | 재학 | 휴학 | 중퇴 | 졸업예정
  admission_ym       TEXT,                                  -- 입학 연월 (YYYY-MM-01)
  graduation_ym      TEXT,                                  -- 졸업(예정) 연월 (YYYY-MM-01). 재학·휴학이면 NULL일 수 있다
  gpa                REAL,                                  -- 학점. NULL이면 미입력
  gpa_scale          REAL CHECK (gpa_scale IN (4.0, 4.3, 4.5)),
                                                            -- 학점 만점 기준. gpa가 있으면 함께 입력
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  CHECK (gpa IS NULL OR (gpa_scale IS NOT NULL AND gpa >= 0 AND gpa <= gpa_scale))
);

-- 경력. 여러 건 등록한다.
CREATE TABLE career (
  id            TEXT PRIMARY KEY,                           -- UUID
  company_name  TEXT NOT NULL,                              -- 회사명
  department    TEXT,                                       -- 부서
  job_title     TEXT,                                       -- 직급·직책
  duties        TEXT,                                       -- 담당 업무
  start_ym      TEXT NOT NULL,                              -- 입사 연월 (YYYY-MM-01)
  end_ym        TEXT,                                       -- 퇴사 연월 (YYYY-MM-01). NULL이면 재직 중
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  CHECK (end_ym IS NULL OR end_ym >= start_ym)
);

-- 경력별 직무. 한 경력에 여러 직무를 고를 수 있다.
CREATE TABLE career_job_category (
  career_id          TEXT NOT NULL REFERENCES career (id),
  job_category_id    INTEGER NOT NULL,                      -- 서버 job_category.id (FK 없음)
  job_category_name  TEXT NOT NULL,                         -- 선택 당시 직무 분류명 복사본
  created_at         TEXT NOT NULL,
  PRIMARY KEY (career_id, job_category_id)
);

-- 자격증
CREATE TABLE certificate (
  id                  TEXT PRIMARY KEY,                     -- UUID
  name                TEXT NOT NULL,                        -- 자격증명
  issuer              TEXT,                                 -- 발급 기관
  acquired_date       TEXT,                                 -- 취득일 (YYYY-MM-DD)
  certificate_number  TEXT,                                 -- 자격번호. 일부 지원서가 진위 확인용으로 요구
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

-- 어학 성적
CREATE TABLE language_score (
  id                   TEXT PRIMARY KEY,                    -- UUID
  test_name            TEXT NOT NULL,                       -- 시험명. 예: TOEIC, TOEIC Speaking, OPIc
  score                TEXT NOT NULL,                       -- 점수 또는 등급. 예: 850, IH. 등급이 있어 TEXT로 저장
  test_date            TEXT,                                -- 응시일 (YYYY-MM-DD). 유효기간 계산에 사용
  registration_number  TEXT,                                -- 수험·등록번호
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);

-- 포트폴리오·GitHub 등 링크
CREATE TABLE link (
  id          TEXT PRIMARY KEY,                             -- UUID
  label       TEXT NOT NULL,                                -- 표시 이름. 예: GitHub, 포트폴리오
  url         TEXT NOT NULL,
  sort_order  INTEGER NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

-- 관심 직무. 같은 직무는 한 번만 등록한다 (WF-ACC-06).
CREATE TABLE interest_job_category (
  job_category_id    INTEGER PRIMARY KEY,                   -- 서버 job_category.id (FK 없음)
  job_category_name  TEXT NOT NULL,                         -- 등록 당시 직무 분류명 복사본
  created_at         TEXT NOT NULL
);

-- 관심 기업. 화면에서 자유 입력하므로 서버 기업과 연결되지 않을 수 있다.
CREATE TABLE interest_company (
  id            TEXT PRIMARY KEY,                           -- UUID
  company_name  TEXT NOT NULL UNIQUE,                       -- 입력한 기업명. 같은 이름은 한 번만 등록
  company_id    INTEGER,                                    -- 서버 company.id (FK 없음). 서버 기업과 연결되면 채움
  created_at    TEXT NOT NULL
);
