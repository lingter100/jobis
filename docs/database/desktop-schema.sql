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


-- =====================================================================
-- ② 경험·파일
-- WF-DATA-02~04·07, 구현 기준 2.2
-- =====================================================================

-- 첨부 파일. 사용자가 고른 파일을 앱 관리 폴더에 사본으로 저장하고 사본을 사용한다.
-- 원본이 이동·삭제돼도 사본으로 계속 동작하며, original_path는 안내용이다 (WF-DATA-04).
-- 교체하면 이 행이 새 사본을 가리킨다. 제출에 사용한 파일은 ④ 지원 도메인의 제출 기록이 별도 사본과 해시로 보관하므로
-- 교체해도 제출 당시 파일은 남는다 (WF-TRACK-02).
-- 자동 읽기(추출) 대상은 PDF·PNG·JPEG, 파일당 10MiB, PDF 20페이지까지다 (구현 기준 2.2).
-- 지원 사이트에 첨부할 수 있는 형식·크기는 사이트마다 다르며 V-01에서 정한다.
CREATE TABLE attachment_file (
  id             TEXT PRIMARY KEY,                          -- UUID
  file_type      TEXT NOT NULL CHECK (file_type IN ('RESUME', 'PORTFOLIO', 'PROOF', 'OTHER')),
                                                            -- 이력서 | 포트폴리오 | 증빙 | 기타
  display_name   TEXT NOT NULL,                             -- 화면에 보여줄 이름 (기본값: 원본 파일명)
  original_path  TEXT,                                      -- 사용자가 고른 원본 위치. 안내용
  stored_path    TEXT NOT NULL,                             -- 앱 관리 폴더의 사본 경로
  mime_type      TEXT NOT NULL,                             -- 예: application/pdf, image/png
  size_bytes     INTEGER NOT NULL,
  content_hash   TEXT NOT NULL,                             -- 사본 내용의 SHA-256. 경로가 같아도 내용이 바뀌었는지 판단한다 (WF-AUTO-14)
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT                                       -- 휴지통 이동 시각. 7일 후 사본과 함께 영구 삭제
);

-- 파일에서 이력·경험을 추출한 결과 (2단계). 사용자가 확인하기 전까지 여기에만 둔다.
-- 사용자가 확인하면 experience·이력 테이블에 반영하며, 기존 이력을 자동으로 덮어쓰지 않는다 (WF-DATA-07).
CREATE TABLE file_extraction (
  id             TEXT PRIMARY KEY,                          -- UUID
  file_id        TEXT NOT NULL REFERENCES attachment_file (id),
  status         TEXT NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'UNSUPPORTED')),
                                                            -- 처리 중 | 추출 완료(확인 대기) | 실패 | 지원하지 않는 형식·한도 초과
  result_json    TEXT,                                      -- 추출 결과(JSON). 원문 근거와 불명확 항목을 함께 담는다
  error_message  TEXT,                                      -- 실패 사유
  confirmed_at   TEXT,                                      -- 사용자가 확인·반영한 시각. NULL이면 미확인
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- 경험. 프로젝트·활동의 역할·행동·성과를 기록하고 여러 자소서·지원에 재사용한다 (WF-DATA-02·03).
-- 모르는 사실은 비워 두며 AI가 채워 넣지 않는다 (구현 기준 2.2).
CREATE TABLE experience (
  id              TEXT PRIMARY KEY,                         -- UUID
  title           TEXT NOT NULL,                            -- 경험 제목
  start_ym        TEXT,                                     -- 시작 연월 (YYYY-MM-01)
  end_ym          TEXT,                                     -- 종료 연월 (YYYY-MM-01). NULL이면 진행 중 또는 미입력
  role            TEXT,                                     -- 맡은 역할
  action          TEXT,                                     -- 한 일·행동
  result          TEXT,                                     -- 성과
  source          TEXT NOT NULL CHECK (source IN ('MANUAL', 'EXTRACTED')),
                                                            -- 직접 입력 | 파일 추출 후 사용자 확인
  source_file_id  TEXT REFERENCES attachment_file (id),     -- source가 EXTRACTED면 추출한 파일
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  deleted_at      TEXT,                                     -- 휴지통 이동 시각. 7일 후 영구 삭제
  CHECK ((source = 'MANUAL' AND source_file_id IS NULL) OR (source = 'EXTRACTED' AND source_file_id IS NOT NULL)),
  CHECK (end_ym IS NULL OR start_ym IS NULL OR end_ym >= start_ym)
);

-- 경험에 사용한 기술. 검색과 2단계 경험 매칭에 사용한다.
CREATE TABLE experience_skill (
  experience_id  TEXT NOT NULL REFERENCES experience (id),
  name           TEXT NOT NULL,                             -- 기술명. 예: Java, Spring Boot
  created_at     TEXT NOT NULL,
  PRIMARY KEY (experience_id, name)
);


-- =====================================================================
-- ③ 즐겨찾기
-- WF-JOB-06, WF-CAL-05, WF-TRN-03
-- 즐겨찾기는 PC에 저장한다. 오프라인 목록 표시용으로 기업명·제목만 복사하고,
-- 마감일처럼 바뀌는 값은 온라인일 때 서버 값을 사용한다.
-- =====================================================================

CREATE TABLE job_posting_bookmark (
  job_posting_id  INTEGER PRIMARY KEY,                      -- 서버 job_posting.id (FK 없음). 같은 공고는 한 번만
  company_name    TEXT NOT NULL,                            -- 등록 당시 기업명 복사본
  title           TEXT NOT NULL,                            -- 등록 당시 공고 제목 복사본
  created_at      TEXT NOT NULL
);

CREATE TABLE training_bookmark (
  training_id  INTEGER PRIMARY KEY,                         -- 서버 training.id (FK 없음)
  institution  TEXT NOT NULL,                               -- 등록 당시 교육 기관 복사본
  title        TEXT NOT NULL,                               -- 등록 당시 교육 과정명 복사본
  created_at   TEXT NOT NULL
);


-- =====================================================================
-- ③ 자소서
-- WF-CL-01~15, 구현 기준 2.2
-- 저장: 입력 후 1초 동안 변경이 없으면 자동 저장(버전 없음).
--       수동 저장·AI 결과 반영·제출 준비·복원 때 문서 단위 버전을 남긴다.
-- 상태: 자소서에는 작성 상태만 둔다. 제출·전형 결과는 ④ 지원 도메인(application)에 두고,
--       목록 보드는 둘을 합쳐 보여준다 (WF-CL-03).
-- =====================================================================

CREATE TABLE cover_letter (
  id                   TEXT PRIMARY KEY,                    -- UUID
  title                TEXT NOT NULL,                       -- 자소서 제목
  origin               TEXT NOT NULL CHECK (origin IN ('MANUAL', 'AI_DRAFT')),
                                                            -- 직접 작성으로 시작 | AI 초안으로 시작. 보드의 "AI 자소서" 칸 구분
  writing_status       TEXT NOT NULL CHECK (writing_status IN ('WRITING', 'COMPLETED')),
                                                            -- 작성 중 | 작성 완료
  job_posting_id       INTEGER,                             -- 서버 job_posting.id (FK 없음). 공고 없이 쓴 자소서는 NULL
  job_posting_version  INTEGER,                             -- 문항을 가져온 공고 버전. 서버 job_posting_version.snapshot으로 당시 공고를 볼 수 있다
  position_id          INTEGER,                             -- 서버 job_posting_position.id (FK 없음)
  company_name         TEXT,                                -- 작성 당시 기업명 복사본
  position_name        TEXT,                                -- 작성 당시 직무명 복사본
  deadline_at          TEXT,                                -- 작성 당시 마감 시각 복사본 (UTC). 마감일 정렬에 사용. NULL은 정렬 시 맨 뒤
  deadline_precision   TEXT CHECK (deadline_precision IN ('DATETIME', 'DATE')),
                                                            -- DATE면 시각 없이 날짜만 표시한다 (WF-NFR-05)
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  deleted_at           TEXT,                                -- 휴지통 이동 시각. 7일 후 영구 삭제 (WF-CL-11)
  CHECK ((job_posting_id IS NULL AND position_id IS NULL) OR (job_posting_id IS NOT NULL AND job_posting_version IS NOT NULL))
);

-- 자소서 문항. 공고에서 가져온 문항은 질문·제한 조건을 복사해 두며,
-- 공고가 바뀌어도 자동으로 덮어쓰지 않는다 (WF-SRC-07).
CREATE TABLE cover_letter_item (
  id                   TEXT PRIMARY KEY,                    -- UUID
  cover_letter_id      TEXT NOT NULL REFERENCES cover_letter (id),
  sort_order           INTEGER NOT NULL,                    -- 문항 순서
  question             TEXT NOT NULL,                       -- 질문
  answer               TEXT NOT NULL DEFAULT '',            -- 답변
  question_id          INTEGER,                             -- 서버 job_posting_question.id (FK 없음). 직접 추가한 문항은 NULL
  limit_value          INTEGER,                             -- 분량 제한 값. NULL이면 미확인
  limit_unit           TEXT CHECK (limit_unit IN ('CHAR', 'BYTE')),
                                                            -- 글자 | 바이트. 글자 수는 코드로 계산한다 (WF-CL-14)
  includes_whitespace  INTEGER CHECK (includes_whitespace IN (0, 1)),
                                                            -- 공백 포함 여부. NULL이면 미확인
  revision             INTEGER NOT NULL DEFAULT 0,          -- 저장할 때마다 1 증가. 늦게 도착한 AI 응답 판단에 사용 (WF-CL-15)
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  UNIQUE (cover_letter_id, sort_order)
);

-- 자소서 버전. 문서 전체(제목·문항·답변)를 스냅샷으로 남긴다 (WF-CL-09).
CREATE TABLE cover_letter_version (
  id               TEXT PRIMARY KEY,                        -- UUID
  cover_letter_id  TEXT NOT NULL REFERENCES cover_letter (id),
  version_no       INTEGER NOT NULL,                        -- 자소서별 1부터 증가
  reason           TEXT NOT NULL CHECK (reason IN ('MANUAL_SAVE', 'AI_APPLY', 'SUBMISSION_PREP', 'RESTORE')),
                                                            -- 수동 저장 | AI 결과 반영 | 제출 준비 | 이전 버전 복원
  snapshot_json    TEXT NOT NULL,                           -- 제목과 전체 문항(질문·답변·제한 조건)의 JSON
  created_at       TEXT NOT NULL,
  UNIQUE (cover_letter_id, version_no)
);

-- 문항별로 고른 경험. 같은 경험을 여러 자소서에 재사용해도 문서끼리 섞이지 않는다 (WF-DATA-03).
CREATE TABLE cover_letter_item_experience (
  item_id        TEXT NOT NULL REFERENCES cover_letter_item (id),
  experience_id  TEXT NOT NULL REFERENCES experience (id),
  created_at     TEXT NOT NULL,
  PRIMARY KEY (item_id, experience_id)
);

-- 문항별 AI 초안·첨삭 요청과 결과 (WF-CL-07·13·15).
-- 결과는 PC에 저장하고, 사용자가 원문과 비교해 선택했을 때만 반영한다. 반영하면 AI_APPLY 버전이 생긴다.
-- 응답이 왔을 때 문항의 revision이 item_revision과 다르면 자동 반영하지 않고 제안으로만 보여준다.
CREATE TABLE cover_letter_ai_request (
  id               TEXT PRIMARY KEY,                        -- UUID
  cover_letter_id  TEXT NOT NULL REFERENCES cover_letter (id),
  item_id          TEXT NOT NULL REFERENCES cover_letter_item (id),
  request_type     TEXT NOT NULL CHECK (request_type IN ('DRAFT', 'REVISION')),
                                                            -- 초안 생성 | 첨삭
  item_revision    INTEGER NOT NULL,                        -- 요청 당시 문항의 revision
  status           TEXT NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'CANCELED')),
  result_text      TEXT,                                    -- AI 결과(초안 또는 개선안과 이유)
  error_message    TEXT,                                    -- 실패 사유. 실패해도 기존 답변은 그대로 둔다
  applied_at       TEXT,                                    -- 사용자가 결과를 반영한 시각. NULL이면 미반영
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL
);


-- =====================================================================
-- ④ 지원·승인·제출
-- WF-AUTO-01~16, WF-TRACK-01·02, WF-CL-12, 명세서 3.3·6장, 구현 기준 2.3
--
-- 상태는 시스템 설계서 6.1의 세 축으로 나눈다. 실행 실패가 이미 확인한 접수 결과를 지우지 않고,
-- 사용자의 수동 기록이 자동 접수 확인으로 바뀌지 않게 하기 위해서다.
--  1) 실행 상태:       application_run.status (PC 작업 제어·실행기 이벤트가 갱신)
--  2) 저장·접수 상태:  application.process_status (사이트 근거를 확인한 실행기만 갱신)
--  3) 채용 진행 상태:  application.user_apply_status + application_stage_result (항상 사용자 입력)
--
-- 자소서 목록 보드(12칸)는 다음처럼 계산한다.
--  - 지원이 없으면 "작성 중"
--  - process_status = SUBMITTED_CONFIRMED 이거나 user_apply_status = APPLIED이면 "제출 완료"
--    (화면에서 접수 확인과 사용자 기록을 구분해 표시한다)
--  - user_apply_status = NOT_SUBMITTED이면 "미제출"
--  - 서류·1차·2차·최종 칸은 application_stage_result의 가장 늦은 단계 결과
--
-- 제출 당시 기록(submission_*)과 승인(submission_approval)은 자소서·파일 ID를 FK 없이 저장하고
-- 내용은 스냅샷·사본으로 따로 보관한다. 이후 자소서·파일을 수정하거나 지워도 당시 기록이 바뀌지 않는다 (WF-TRACK-02).
-- =====================================================================

-- 지원 1건. 같은 공고·직무에 다시 지원하면 attempt_no를 올려 별도 건으로 만든다 (구현 기준 2.3).
CREATE TABLE application (
  id                   TEXT PRIMARY KEY,                    -- UUID
  job_posting_id       INTEGER NOT NULL,                    -- 서버 job_posting.id (FK 없음)
  job_posting_version  INTEGER NOT NULL,                    -- 지원 대상 공고 버전
  position_id          INTEGER NOT NULL,                    -- 서버 job_posting_position.id (FK 없음)
  attempt_no           INTEGER NOT NULL DEFAULT 1,          -- 같은 공고·직무의 지원 회차
  company_name         TEXT NOT NULL,                       -- 지원 당시 기업명 복사본
  position_name        TEXT NOT NULL,                       -- 지원 당시 직무명 복사본
  apply_url            TEXT,                                -- 지원 사이트 주소. 실행 전 허용 사이트인지 확인한다 (WF-AUTO-13)
  cover_letter_id      TEXT REFERENCES cover_letter (id),   -- 사용할 자소서. 고르기 전에는 NULL.
                                                            -- 지원이 연결된 자소서를 영구 삭제하려면 앱이 먼저 안내한다
  submit_method        TEXT CHECK (submit_method IN ('AUTO', 'MANUAL')),
                                                            -- 자동 제출 | 사용자가 사이트에서 직접 제출. 정하기 전에는 NULL
  process_status       TEXT NOT NULL CHECK (process_status IN (
                         'UNCONFIRMED', 'INPUT_VERIFIED', 'DRAFT_SAVED',
                         'SUBMIT_REQUESTED', 'SUBMITTED_CONFIRMED', 'NEEDS_CHECK')),
                                                            -- 저장·접수 상태. 사이트에서 확인한 근거로만 바꾼다.
                                                            -- 미확인 | 입력 확인 | 사이트 임시 저장 확인 |
                                                            -- 제출 요청 기록 | 접수 확인 | 확인 필요(결과 불명)
                                                            -- DRAFT_SAVED는 사이트 재조회로 저장을 확인했을 때만 기록한다 (WF-AUTO-08)
                                                            -- SUBMIT_REQUESTED 이후 응답이 없으면 NEEDS_CHECK로 두고,
                                                            -- 사이트 상태를 확인하기 전에 다시 제출하지 않는다 (WF-AUTO-11)
  user_apply_status    TEXT CHECK (user_apply_status IN ('APPLIED', 'NOT_SUBMITTED')),
                                                            -- 채용 진행 상태 중 사용자 기록: 지원했음 | 미제출. NULL이면 기록 없음.
                                                            -- 사이트에서 직접 제출한 경우 사용자가 APPLIED로 기록하며,
                                                            -- 접수 근거를 확인하기 전까지 process_status를 바꾸지 않는다 (WF-AUTO-09)
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL,
  UNIQUE (job_posting_id, position_id, attempt_no)
);

-- 이 지원에 첨부할 파일
CREATE TABLE application_attachment (
  application_id    TEXT NOT NULL REFERENCES application (id),
  file_id           TEXT NOT NULL REFERENCES attachment_file (id),
  site_field_label  TEXT,                                   -- 첨부할 사이트 항목 이름. 예: 이력서, 포트폴리오
  created_at        TEXT NOT NULL,
  PRIMARY KEY (application_id, file_id)
);

-- 저장·접수 상태(process_status) 변경 이력.
CREATE TABLE application_status_history (
  id              TEXT PRIMARY KEY,                         -- UUID
  application_id  TEXT NOT NULL REFERENCES application (id),
  from_status     TEXT,                                     -- 이전 상태. 최초 생성이면 NULL
  to_status       TEXT NOT NULL,                            -- 바뀐 상태 (application.process_status 값)
  source          TEXT NOT NULL CHECK (source IN ('SITE_VERIFIED', 'SYSTEM')),
                                                            -- 사이트에서 확인 | 앱 내부 처리(예: 응답 없음으로 NEEDS_CHECK 전환).
                                                            -- 사용자 기록은 이 이력이 아닌 user_apply_status·application_stage_result에 둔다
  evidence_note   TEXT,                                     -- 근거 요약. 예: 접수번호 확인, 지원 내역 페이지 재조회
  created_at      TEXT NOT NULL
);

-- 채용 진행 결과. 초기에는 사용자가 직접 입력한다 (명세서 1.2, WF-CL-12).
CREATE TABLE application_stage_result (
  id              TEXT PRIMARY KEY,                         -- UUID
  application_id  TEXT NOT NULL REFERENCES application (id),
  stage           TEXT NOT NULL CHECK (stage IN ('DOCUMENT', 'FIRST', 'SECOND', 'FINAL')),
                                                            -- 서류 | 1차 | 2차 | 최종
  result          TEXT NOT NULL CHECK (result IN ('PASS', 'FAIL')),
  recorded_at     TEXT NOT NULL,                            -- 사용자가 결과를 기록한 시각
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL,
  UNIQUE (application_id, stage)
);

-- 자동 입력 실행 1회. 한 PC에서 동시에 실행 중인 작업은 1개뿐이다 (구현 기준 2.3).
CREATE TABLE application_run (
  id                   TEXT PRIMARY KEY,                    -- UUID
  application_id       TEXT NOT NULL REFERENCES application (id),
  status               TEXT NOT NULL CHECK (status IN ('QUEUED', 'RUNNING', 'WAITING_USER', 'PAUSED', 'CANCELED', 'COMPLETED', 'FAILED')),
                                                            -- 대기 | 실행 중 | 사용자 처리 대기 | 일시 중지(재개 가능) |
                                                            -- 중단(사용자 취소, 재개 불가) | 종료 | 실패
                                                            -- 중단을 받은 뒤 새로운 브라우저 조작을 시작하지 않는다 (WF-AUTO-16)
  current_step         TEXT,                                -- 현재 단계. 예: OPEN_SITE, LOGIN, FILL_FORM, ATTACH, SAVE_DRAFT, SUBMIT, VERIFY
  wait_reason          TEXT CHECK (wait_reason IN ('LOGIN', 'CAPTCHA', 'IDENTITY', 'MISSING_VALUE', 'CONSENT')),
                                                            -- 사용자 처리가 필요한 이유. 인증 값은 AI로 보내지 않는다 (WF-AUTO-05)
  last_confirmed_step  TEXT,                                -- 마지막으로 결과를 확인한 단계. 중단 후 재개할 때 사이트 상태와 대조하는 기준 (WF-AUTO-16)
  error_message        TEXT,                                -- 실패 사유
  started_at           TEXT,                                -- 실행 시작 시각
  ended_at             TEXT,                                -- 종료 시각
  created_at           TEXT NOT NULL,
  updated_at           TEXT NOT NULL
);
-- 실행 중(RUNNING)이거나 사용자 처리 대기(WAITING_USER)인 실행은 PC 전체에서 1건만 허용한다.
CREATE UNIQUE INDEX ux_application_run_active ON application_run ((1)) WHERE status IN ('RUNNING', 'WAITING_USER');

-- 사이트 입력 항목별 처리 결과. 처리하지 못한 항목을 성공으로 넘기지 않기 위한 근거다 (WF-AUTO-06).
-- 입력한 값 자체는 저장하지 않고 어디서 가져왔는지만 남긴다.
CREATE TABLE application_field_input (
  id            TEXT PRIMARY KEY,                           -- UUID
  run_id        TEXT NOT NULL REFERENCES application_run (id),
  field_label   TEXT NOT NULL,                              -- 사이트의 입력 항목 이름
  value_source  TEXT,                                       -- 값의 출처. 예: profile.phone, cover_letter_item:<id>, attachment_file:<id>, USER_INPUT
  status        TEXT NOT NULL CHECK (status IN ('FILLED', 'NEEDS_USER', 'UNSUPPORTED')),
                                                            -- 입력 완료 | 사용자 입력 필요 | 처리 불가
  note          TEXT,                                       -- 사용자에게 보여줄 안내
  created_at    TEXT NOT NULL
);

-- 제출 직전 승인. 1건을 1회만 사용한다 (WF-AUTO-09·14, 구현 기준 2.3).
-- 10분이 지나거나, 본문·대상·파일 내용이 바뀌거나, 앱을 다시 실행하면 무효다.
-- 유효 여부는 앱이 제출 직전에 content_hash를 다시 계산해 판단한다.
CREATE TABLE submission_approval (
  id                       TEXT PRIMARY KEY,                -- UUID
  application_id           TEXT NOT NULL REFERENCES application (id),
  cover_letter_version_id  TEXT NOT NULL,                   -- 승인한 자소서 버전 ID (FK 없음, 기록 보존용)
  content_hash             TEXT NOT NULL,                   -- 대상 공고·직무, 자소서 본문, 첨부 파일 해시, 동의 선택을 묶은 SHA-256
  consent_json             TEXT NOT NULL,                   -- 약관·개인정보 동의·서약에 대한 사용자 선택. AI나 기본값으로 채우지 않는다 (WF-AUTO-15)
  approved_at              TEXT NOT NULL,                   -- 승인 시각
  expires_at               TEXT NOT NULL,                   -- 만료 시각 (승인 + 10분)
  used_at                  TEXT,                            -- 제출에 사용한 시각. 값이 있으면 다시 쓸 수 없다
  invalidated_reason       TEXT CHECK (invalidated_reason IN ('EXPIRED', 'CONTENT_CHANGED', 'APP_RESTARTED', 'TARGET_CHANGED')),
                                                            -- 무효가 된 이유. NULL이면 유효하거나 사용됨
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);

-- 제출 당시 기록과 접수 근거 (WF-AUTO-10, WF-TRACK-02).
-- 클릭 성공이나 모델 응답만으로 CONFIRMED로 기록하지 않는다.
CREATE TABLE submission_record (
  id                          TEXT PRIMARY KEY,             -- UUID
  application_id              TEXT NOT NULL REFERENCES application (id),
  approval_id                 TEXT REFERENCES submission_approval (id),
                                                            -- 자동 제출에 사용한 승인. 직접 제출(MANUAL)은 NULL
  submitted_at                TEXT NOT NULL,                -- 제출 요청 시각
  result                      TEXT NOT NULL CHECK (result IN ('CONFIRMED', 'NEEDS_CHECK', 'FAILED')),
                                                            -- 접수 확인 | 확인 필요(결과 불명, 재제출 금지) | 실패
  evidence_type               TEXT CHECK (evidence_type IN ('RECEIPT_NO', 'COMPLETION_PAGE', 'HISTORY_PAGE')),
                                                            -- 접수 근거 종류: 접수번호 | 완료 화면 | 지원 내역 재조회
  receipt_no                  TEXT,                         -- 사이트 접수번호
  evidence_file_path          TEXT,                         -- 근거 화면 캡처 경로 (앱 관리 폴더, 암호화 방식은 V-04)
  cover_letter_snapshot_json  TEXT NOT NULL,                -- 제출한 자소서 내용 스냅샷
  created_at                  TEXT NOT NULL,
  updated_at                  TEXT NOT NULL,
  CHECK (result <> 'CONFIRMED' OR evidence_type IS NOT NULL)
);

-- 제출에 사용한 파일의 사본. 원본 파일을 교체·삭제해도 남는다.
CREATE TABLE submission_file (
  id                TEXT PRIMARY KEY,                       -- UUID
  submission_id     TEXT NOT NULL REFERENCES submission_record (id),
  source_file_id    TEXT,                                   -- 원래 attachment_file.id (FK 없음, 기록 보존용)
  site_field_label  TEXT,                                   -- 첨부한 사이트 항목 이름
  stored_copy_path  TEXT NOT NULL,                          -- 제출 당시 파일 사본 경로
  content_hash      TEXT NOT NULL,                          -- 사본의 SHA-256
  created_at        TEXT NOT NULL
);


-- =====================================================================
-- ⑤ 알림
-- WF-NOT-01·02, WD-08(앱 내 알림)
-- 앱 실행 중 마감·관심 공고·작업 결과 알림을 만든다. 앱이 꺼져 있던 동안 생겼어야 할 알림은
-- 다음 실행 때 app_state의 notification_last_checked_at 이후를 확인해 만든다.
-- 외부 메신저·문자·이메일 발송은 하지 않는다.
-- =====================================================================

CREATE TABLE notification (
  id           TEXT PRIMARY KEY,                            -- UUID
  category     TEXT NOT NULL CHECK (category IN ('RECOMMENDED_POSTING', 'INTEREST_COMPANY', 'COVER_LETTER_DEADLINE', 'APPLICATION_RESULT')),
                                                            -- 맞춤 공고 | 관심 기업 새 공고 | 자소서 마감 임박 | 지원 작업 결과
  message      TEXT NOT NULL,                               -- 알림 문구
  detail       TEXT,                                        -- 보조 문구. 예: 한빛전자, 누리금융 외 1개
  target_type  TEXT CHECK (target_type IN ('JOB_POSTING', 'COVER_LETTER', 'APPLICATION')),
                                                            -- 알림을 눌렀을 때 이동할 대상 종류
  target_id    TEXT,                                        -- 대상 ID. 서버 공고 ID 또는 PC의 UUID (FK 없음).
                                                            -- 대상이 지워졌거나 마감됐으면 누를 때 이유를 안내한다 (WF-NOT-02)
  dedup_key    TEXT NOT NULL UNIQUE,                        -- 같은 알림을 두 번 만들지 않기 위한 키. 예: DEADLINE:<자소서ID>:D-1
  read_at      TEXT,                                        -- 읽은 시각. NULL이면 안 읽음
  created_at   TEXT NOT NULL
);

-- 앱 상태·설정 값 (키-값)
CREATE TABLE app_state (
  key         TEXT PRIMARY KEY,                             -- 예: notification_last_checked_at
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);


-- =====================================================================
-- ⑤ 경력기술서
-- WF-CP-01~03
-- 시작할 때 이력(profile·education·career·certificate·language_score·link)을 불러와 복사한 뒤 편집한다.
-- 이후 이력을 고쳐도 이미 쓴 경력기술서는 바뀌지 않는다.
-- PDF 내보내기는 사용자가 고른 위치에 저장하고 끝나므로 경로를 저장하지 않는다.
-- =====================================================================

CREATE TABLE career_profile (
  id            TEXT PRIMARY KEY,                           -- UUID
  title         TEXT NOT NULL,                              -- 경력기술서 이름. 지원처별로 여러 개 만들 수 있다
  content_json  TEXT NOT NULL,                              -- 7개 영역의 JSON: intro(자기소개), personal(인적사항), career(전문분야·기술),
                                                            -- careerItems(경력 목록), education(학력), certificates(외국어·자격증·기타), portfolio(포트폴리오·자료).
                                                            -- 각 값에 source(USER | AI)를 붙여 원문과 AI 생성 내용을 구분한다 (WF-CP-02)
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT                                        -- 휴지통 이동 시각. 7일 후 영구 삭제
);

-- 경력기술서 영역별 AI 생성 요청과 결과 (2단계). 사용자가 확인했을 때만 반영한다.
CREATE TABLE career_profile_ai_request (
  id             TEXT PRIMARY KEY,                          -- UUID
  profile_id     TEXT NOT NULL REFERENCES career_profile (id),
  section        TEXT NOT NULL CHECK (section IN ('intro', 'personal', 'career', 'careerItems', 'education', 'certificates', 'portfolio')),
                                                            -- 대상 영역 (content_json의 키)
  status         TEXT NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'CANCELED')),
  result_text    TEXT,                                      -- AI 결과
  error_message  TEXT,                                      -- 실패 사유. 실패해도 기존 내용은 그대로 둔다
  applied_at     TEXT,                                      -- 반영한 시각. NULL이면 미반영
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
