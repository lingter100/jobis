-- Jobis 중앙 개인 자료 (MySQL 8.0.16+) / ADR-0007
-- 적용 순서: server-schema.sql 다음. 설계 DDL이며 제품 마이그레이션 적용 완료가 아니다.
-- 개인 자료의 owner는 인증된 서버 세션으로 정한다. 클라이언트가 보낸 member_id를 신뢰하지 않는다.
-- 모든 개인 관계에 member_id 복합 FK를 사용한다. API 권한 검사를 대체하지 않는다.
-- 시간: DATETIME(6), UTC. UUID/해시: ASCII binary. 모든 PK는 NOT NULL.
-- 삭제: security-and-lifecycle.md의 트랜잭션과 파일 수명 규칙. 무조건 CASCADE 삭제 금지.
-- 파일 교체는 새 attachment_file ID 생성. 기존 READY 객체·해시를 덮어쓰지 않는다.
-- source_file_id/file_id는 삭제 시 같은 소유자 트랜잭션에서 NULL로 해제하고 출처 해시는 남긴다.
-- 암호화·권한·백업은 설계 요구사항이며 이 DDL만으로 구현되지 않는다.

-- profile: 인증된 member_id의 개인 영역
CREATE TABLE profile (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  name VARCHAR(255),
  birth_date DATE,
  email TEXT,
  phone TEXT,
  address TEXT,
  career_type VARCHAR(40) CHECK (career_type IN ('NEW', 'EXPERIENCED', 'BOTH')),
  total_career_years INT CHECK (total_career_years BETWEEN 1 AND 20),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  UNIQUE (member_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- education: 인증된 member_id의 개인 영역
CREATE TABLE education (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  level VARCHAR(40) NOT NULL CHECK (level IN ('ELEMENTARY', 'MIDDLE', 'HIGH', 'COLLEGE', 'UNIVERSITY', 'MASTER', 'DOCTOR')),
  school_name VARCHAR(255) NOT NULL,
  major TEXT,
  graduation_status VARCHAR(40) NOT NULL CHECK (graduation_status IN ('GRADUATED', 'ENROLLED', 'ON_LEAVE', 'DROPPED_OUT', 'EXPECTED')),
  admission_ym DATE,
  graduation_ym DATE,
  gpa DECIMAL(5,2),
  gpa_scale DECIMAL(5,2) CHECK (gpa_scale IN (4.0, 4.3, 4.5)),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  CHECK (gpa IS NULL OR (gpa_scale IS NOT NULL AND gpa >= 0 AND gpa <= gpa_scale)),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- career: 인증된 member_id의 개인 영역
CREATE TABLE career (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  department TEXT,
  job_title TEXT,
  duties TEXT,
  start_ym DATE NOT NULL,
  end_ym DATE,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  CHECK (end_ym IS NULL OR end_ym >= start_ym),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- career_job_category: 인증된 member_id의 개인 영역
CREATE TABLE career_job_category (
  member_id BIGINT NOT NULL,
  career_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  job_category_id BIGINT NOT NULL,
  job_category_name VARCHAR(100) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, career_id, job_category_id),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, career_id) REFERENCES career (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- certificate: 인증된 member_id의 개인 영역
CREATE TABLE certificate (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  name VARCHAR(255) NOT NULL,
  issuer TEXT,
  acquired_date DATE,
  certificate_number TEXT,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- language_score: 인증된 member_id의 개인 영역
CREATE TABLE language_score (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  test_name TEXT NOT NULL,
  score TEXT NOT NULL,
  test_date DATE,
  registration_number TEXT,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- link: 인증된 member_id의 개인 영역
CREATE TABLE link (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  sort_order INT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- interest_job_category: 인증된 member_id의 개인 영역
CREATE TABLE interest_job_category (
  job_category_id BIGINT NOT NULL,
  member_id BIGINT NOT NULL,
  job_category_name VARCHAR(100) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  PRIMARY KEY (member_id, job_category_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- interest_company: 인증된 member_id의 개인 영역
CREATE TABLE interest_company (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  company_id BIGINT,
  created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, company_name),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- attachment_file: 인증된 member_id의 개인 영역
CREATE TABLE attachment_file (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  file_type VARCHAR(40) NOT NULL CHECK (file_type IN ('RESUME', 'PORTFOLIO', 'PROOF', 'OTHER')),
  display_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  upload_status VARCHAR(20) NOT NULL CHECK (upload_status IN ('PENDING', 'READY', 'FAILED', 'PURGED')),
  deleted_at DATETIME(6),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- file_extraction: 인증된 member_id의 개인 영역
CREATE TABLE file_extraction (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  status VARCHAR(40) NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'UNSUPPORTED')),
  result_json JSON,
  error_message TEXT,
  confirmed_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  file_content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, file_id) REFERENCES attachment_file (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- experience: 인증된 member_id의 개인 영역
CREATE TABLE experience (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  content_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  start_ym DATE,
  end_ym DATE,
  role_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin,
  action_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin,
  result_enc MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin,
  source VARCHAR(40) NOT NULL CHECK (source IN ('MANUAL', 'EXTRACTED')),
  source_file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  deleted_at DATETIME(6),
  source_file_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
  source_file_name VARCHAR(255),
  CHECK (source <> 'EXTRACTED' OR source_file_hash IS NOT NULL),
  CHECK (end_ym IS NULL OR start_ym IS NULL OR end_ym >= start_ym),
  CONSTRAINT ck_experience_content_encrypted CHECK (
    content_enc LIKE 'v1:%'
    AND (role_enc IS NULL OR role_enc LIKE 'v1:%')
    AND (action_enc IS NULL OR action_enc LIKE 'v1:%')
    AND (result_enc IS NULL OR result_enc LIKE 'v1:%')),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  INDEX idx_experience_owner_list (member_id, deleted_at, updated_at),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, source_file_id) REFERENCES attachment_file (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- experience_skill: 인증된 member_id의 개인 영역
CREATE TABLE experience_skill (
  member_id BIGINT NOT NULL,
  experience_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(255) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, experience_id, name),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, experience_id) REFERENCES experience (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- job_posting_bookmark: 인증된 member_id의 개인 영역
CREATE TABLE job_posting_bookmark (
  job_posting_id BIGINT NOT NULL,
  member_id BIGINT NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  title VARCHAR(300) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  PRIMARY KEY (member_id, job_posting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cover_letter: 인증된 member_id의 개인 영역
CREATE TABLE cover_letter (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  origin VARCHAR(40) NOT NULL CHECK (origin IN ('MANUAL', 'AI_DRAFT')),
  writing_status VARCHAR(40) NOT NULL CHECK (writing_status IN ('WRITING', 'COMPLETED')),
  job_posting_id BIGINT,
  job_posting_version INT,
  position_id BIGINT,
  company_name VARCHAR(255),
  position_name TEXT,
  deadline_at DATETIME(6),
  deadline_precision VARCHAR(40) CHECK (deadline_precision IN ('DATETIME', 'DATE')),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  deleted_at DATETIME(6),
  revision BIGINT NOT NULL DEFAULT 0,
  CHECK ((job_posting_id IS NULL AND position_id IS NULL) OR (job_posting_id IS NOT NULL AND job_posting_version IS NOT NULL)),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cover_letter_item: 인증된 member_id의 개인 영역
CREATE TABLE cover_letter_item (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  cover_letter_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sort_order INT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  question_id BIGINT,
  limit_value INT,
  limit_unit VARCHAR(40) CHECK (limit_unit IN ('CHAR', 'BYTE')),
  includes_whitespace INT CHECK (includes_whitespace IN (0, 1)),
  revision INT NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE (cover_letter_id, sort_order),
  UNIQUE (member_id, cover_letter_id, id),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, cover_letter_id) REFERENCES cover_letter (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cover_letter_version: 인증된 member_id의 개인 영역
CREATE TABLE cover_letter_version (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  cover_letter_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_no INT NOT NULL,
  reason VARCHAR(40) NOT NULL CHECK (reason IN ('MANUAL_SAVE', 'AI_APPLY', 'SUBMISSION_PREP', 'RESTORE')),
  snapshot_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE (cover_letter_id, version_no),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, cover_letter_id) REFERENCES cover_letter (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cover_letter_item_experience: 인증된 member_id의 개인 영역
CREATE TABLE cover_letter_item_experience (
  member_id BIGINT NOT NULL,
  item_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  experience_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, item_id, experience_id),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, item_id) REFERENCES cover_letter_item (member_id, id),
  FOREIGN KEY (member_id, experience_id) REFERENCES experience (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- cover_letter_ai_request: 인증된 member_id의 개인 영역
CREATE TABLE cover_letter_ai_request (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  cover_letter_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  item_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_type VARCHAR(40) NOT NULL CHECK (request_type IN ('DRAFT', 'REVISION')),
  item_revision INT NOT NULL,
  status VARCHAR(40) NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'CANCELED')),
  result_text TEXT,
  error_message TEXT,
  applied_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, cover_letter_id) REFERENCES cover_letter (member_id, id),
  FOREIGN KEY (member_id, cover_letter_id, item_id) REFERENCES cover_letter_item (member_id, cover_letter_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- application: 인증된 member_id의 개인 영역
CREATE TABLE application (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  job_posting_id BIGINT NOT NULL,
  job_posting_version INT NOT NULL,
  position_id BIGINT NOT NULL,
  attempt_no INT NOT NULL DEFAULT 1,
  company_name VARCHAR(255) NOT NULL,
  position_name TEXT NOT NULL,
  apply_url TEXT,
  cover_letter_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  submit_method VARCHAR(40) CHECK (submit_method IN ('AUTO', 'MANUAL')),
  process_status VARCHAR(40) NOT NULL CHECK (process_status IN ( 'UNCONFIRMED', 'INPUT_VERIFIED', 'DRAFT_SAVED', 'SUBMIT_REQUESTED', 'SUBMITTED_CONFIRMED', 'NEEDS_CHECK')),
  user_apply_status VARCHAR(40) CHECK (user_apply_status IN ('APPLIED', 'NOT_SUBMITTED')),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  UNIQUE (member_id, job_posting_id, position_id, attempt_no),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, cover_letter_id) REFERENCES cover_letter (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- application_attachment: 인증된 member_id의 개인 영역
CREATE TABLE application_attachment (
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  site_field_key VARCHAR(191) NOT NULL,
  site_field_label TEXT,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, application_id, site_field_key),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id),
  FOREIGN KEY (member_id, file_id) REFERENCES attachment_file (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- application_status_history: 인증된 member_id의 개인 영역
CREATE TABLE application_status_history (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  source VARCHAR(40) NOT NULL CHECK (source IN ('SITE_VERIFIED', 'SYSTEM')),
  evidence_note TEXT,
  created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- application_stage_result: 인증된 member_id의 개인 영역
CREATE TABLE application_stage_result (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  stage VARCHAR(40) NOT NULL CHECK (stage IN ('DOCUMENT', 'FIRST', 'SECOND', 'FINAL')),
  result VARCHAR(40) NOT NULL CHECK (result IN ('PASS', 'FAIL')),
  recorded_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  UNIQUE (application_id, stage),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- notification: 인증된 member_id의 개인 영역
CREATE TABLE notification (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  category VARCHAR(40) NOT NULL CHECK (category IN ('RECOMMENDED_POSTING', 'INTEREST_COMPANY', 'COVER_LETTER_DEADLINE', 'APPLICATION_RESULT')),
  message TEXT NOT NULL,
  detail TEXT,
  target_type VARCHAR(40) CHECK (target_type IN ('JOB_POSTING', 'COVER_LETTER', 'APPLICATION')),
  target_id TEXT,
  dedup_key VARCHAR(255) NOT NULL,
  read_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, dedup_key),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- career_profile: 인증된 member_id의 개인 영역
CREATE TABLE career_profile (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  content_json JSON NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  deleted_at DATETIME(6),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- career_profile_ai_request: 인증된 member_id의 개인 영역
CREATE TABLE career_profile_ai_request (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  profile_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  section VARCHAR(40) NOT NULL CHECK (section IN ('intro', 'personal', 'career', 'careerItems', 'education', 'certificates', 'portfolio')),
  status VARCHAR(40) NOT NULL CHECK (status IN ('PENDING', 'DONE', 'FAILED', 'CANCELED')),
  result_text TEXT,
  error_message TEXT,
  applied_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  profile_revision BIGINT NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, profile_id) REFERENCES career_profile (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 원본 파일은 암호화된 비공개 영속 볼륨, DB에는 이력과 불변 파일 참조만 저장한다.
CREATE TABLE career_material (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  category VARCHAR(20) NOT NULL CHECK (category IN ('CERTIFICATE','PHOTO','AWARD','PORTFOLIO')),
  title VARCHAR(200) NOT NULL,
  issuer VARCHAR(200),
  occurred_on DATE,
  expires_on DATE,
  credential_number VARCHAR(200),
  description TEXT,
  link_url TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  current_file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  deleted_at DATETIME(6),
  purged_at DATETIME(6),
  purge_completed_at DATETIME(6),
  UNIQUE (member_id,id),
  FOREIGN KEY (member_id) REFERENCES app_member(id),
  FOREIGN KEY (member_id,current_file_id) REFERENCES attachment_file(member_id,id),
  CHECK (expires_on IS NULL OR occurred_on IS NULL OR expires_on >= occurred_on),
  CHECK (is_primary = FALSE OR category = 'PHOTO'),
  INDEX idx_career_material_owner (member_id,deleted_at,updated_at),
  INDEX idx_career_material_purge (purge_completed_at,deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE career_material_file (
  member_id BIGINT NOT NULL,
  material_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  version_number INT NOT NULL CHECK (version_number > 0),
  PRIMARY KEY (material_id,file_id),
  UNIQUE (member_id,file_id),
  UNIQUE (material_id,version_number),
  FOREIGN KEY (member_id,material_id) REFERENCES career_material(member_id,id),
  FOREIGN KEY (member_id,file_id) REFERENCES attachment_file(member_id,id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
