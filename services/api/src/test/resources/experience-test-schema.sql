-- V1·V2 마이그레이션의 H2 통합 테스트용 스키마. MySQL 전용 문자셋·정렬·ENGINE만 제외한다.
-- 실제 MySQL의 정렬·CHECK·마이그레이션 검증은 별도로 실행한다.
CREATE TABLE app_member (
  id                BIGINT       NOT NULL AUTO_INCREMENT,
  email             VARCHAR(255) NOT NULL,
  nickname          VARCHAR(30)  NOT NULL,
  role              VARCHAR(20)  NOT NULL DEFAULT 'USER',
  status            VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE',
  suspended_at      DATETIME     NULL    ,
  suspend_reason    VARCHAR(500) NULL    ,
  terms_agreed_at   DATETIME     NOT NULL,
  privacy_agreed_at DATETIME     NOT NULL,
  created_at        DATETIME     NOT NULL,
  updated_at        DATETIME     NOT NULL,
  deleted_at        DATETIME     NULL    ,
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_email (email),
  UNIQUE KEY uk_member_nickname (nickname),
  CONSTRAINT ck_member_status CHECK (status IN ('ACTIVE', 'SUSPENDED', 'WITHDRAWN')),
  CONSTRAINT ck_member_suspension CHECK ((status = 'SUSPENDED') = (suspended_at IS NOT NULL AND suspend_reason IS NOT NULL))
);

CREATE TABLE member_credential (
  member_id             BIGINT       NOT NULL,
  password_hash         VARCHAR(100) NOT NULL,
  failed_login_attempts INT          NOT NULL DEFAULT 0,
  locked_until          DATETIME     NULL    ,
  password_changed_at   DATETIME     NOT NULL,
  created_at            DATETIME     NOT NULL,
  updated_at            DATETIME     NOT NULL,
  PRIMARY KEY (member_id),
  CONSTRAINT fk_credential_member FOREIGN KEY (member_id) REFERENCES app_member (id)
);

CREATE TABLE member_session (
  id                  BIGINT       NOT NULL AUTO_INCREMENT,
  member_id           BIGINT       NOT NULL,
  session_token_hash  CHAR(64)     NOT NULL,
  browser_label       VARCHAR(100) NULL    ,
  expires_at          DATETIME     NOT NULL,
  last_seen_at        DATETIME     NOT NULL,
  revoked_at          DATETIME     NULL    ,
  created_at          DATETIME     NOT NULL,
  updated_at          DATETIME     NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_session_token (session_token_hash),
  KEY idx_member_session_member (member_id, revoked_at, expires_at),
  CONSTRAINT fk_session_member FOREIGN KEY (member_id) REFERENCES app_member (id)
);

CREATE TABLE attachment_file (
  id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  file_type VARCHAR(40) NOT NULL CHECK (file_type IN ('RESUME', 'PORTFOLIO', 'PROOF', 'OTHER')),
  display_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INT NOT NULL,
  content_hash CHAR(64) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  upload_status VARCHAR(20) NOT NULL CHECK (upload_status IN ('PENDING', 'READY', 'FAILED', 'PURGED')),
  deleted_at DATETIME(6),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, id)
);
CREATE TABLE experience (
  id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  content_enc MEDIUMTEXT NOT NULL,
  start_ym DATE,
  end_ym DATE,
  role_enc MEDIUMTEXT,
  action_enc MEDIUMTEXT,
  result_enc MEDIUMTEXT,
  source VARCHAR(40) NOT NULL CHECK (source IN ('MANUAL', 'EXTRACTED')),
  source_file_id CHAR(36),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  deleted_at DATETIME(6),
  source_file_hash CHAR(64),
  source_file_name VARCHAR(255),
  CHECK (source <> 'EXTRACTED' OR source_file_hash IS NOT NULL),
  CHECK (end_ym IS NULL OR start_ym IS NULL OR end_ym >= start_ym),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  INDEX idx_experience_owner_list (member_id, deleted_at, updated_at),
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, source_file_id) REFERENCES attachment_file (member_id, id)
);
CREATE TABLE experience_skill (
  member_id BIGINT NOT NULL,
  experience_id CHAR(36) NOT NULL,
  name VARCHAR(255) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, experience_id, name),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (member_id, experience_id) REFERENCES experience (member_id, id)
);
