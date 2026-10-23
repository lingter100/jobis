-- 경험 원본과 기술 목록. 파일 출처 FK에 필요한 첨부 메타데이터를 함께 생성한다.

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

CREATE TABLE experience (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  content MEDIUMTEXT NOT NULL,
  start_ym DATE,
  end_ym DATE,
  role TEXT,
  action TEXT,
  result TEXT,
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
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  INDEX idx_experience_owner_list (member_id, deleted_at, updated_at),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, source_file_id) REFERENCES attachment_file (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE experience_skill (
  member_id BIGINT NOT NULL,
  experience_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(255) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, experience_id, name),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, experience_id) REFERENCES experience (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
