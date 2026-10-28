-- 172: 양식 확인용 중앙 참조. 기존 공고·회원·공개 관찰 자료를 변경하지 않는다.
CREATE TABLE form_workspace_target (
  target_id CHAR(64) NOT NULL PRIMARY KEY,
  posting_ref CHAR(64) NOT NULL,
  source_posting VARCHAR(200) NOT NULL,
  source_position VARCHAR(200) NOT NULL,
  application_url VARCHAR(2048) NOT NULL,
  title VARCHAR(1000) NOT NULL,
  position_name VARCHAR(1000) NOT NULL,
  created_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE form_workspace (
  application_id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  target_id CHAR(64) NOT NULL,
  session_id CHAR(36) NULL,
  revision BIGINT NOT NULL DEFAULT 0,
  state VARCHAR(30) NOT NULL,
  observation_id CHAR(64) NULL,
  updated_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_form_workspace_owner(member_id,target_id),
  CONSTRAINT fk_form_workspace_member FOREIGN KEY(member_id) REFERENCES app_member(id),
  CONSTRAINT fk_form_workspace_target FOREIGN KEY(target_id) REFERENCES form_workspace_target(target_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE private_form_observation (
  observation_id CHAR(64) NOT NULL PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  binding_revision BIGINT NOT NULL,
  payload LONGTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_private_form_app(application_id,created_at),
  CONSTRAINT fk_private_form_app FOREIGN KEY(application_id) REFERENCES form_workspace(application_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
