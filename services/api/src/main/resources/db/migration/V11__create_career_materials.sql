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
