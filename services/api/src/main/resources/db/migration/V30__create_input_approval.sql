-- 135: 원문은 중복 저장하지 않고, PC 관찰과 사용자 승인 버전만 보관한다.
CREATE TABLE automation_input_observation (
  id CHAR(36) PRIMARY KEY,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  observation_hash CHAR(64) NOT NULL,
  target_hash CHAR(64) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  target_json TEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  KEY idx_input_observation_owner(member_id,created_at),
  CONSTRAINT fk_input_observation_member FOREIGN KEY(member_id) REFERENCES app_member(id),
  CONSTRAINT fk_input_observation_device FOREIGN KEY(device_id) REFERENCES pc_question_device(device_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE automation_input_approval (
  id CHAR(36) PRIMARY KEY,
  member_id BIGINT NOT NULL,
  observation_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  preview_hash CHAR(64) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  state VARCHAR(16) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  revoked_at DATETIME(6) NULL,
  KEY idx_input_approval_owner(member_id,created_at),
  CONSTRAINT fk_input_approval_member FOREIGN KEY(member_id) REFERENCES app_member(id),
  CONSTRAINT fk_input_approval_observation FOREIGN KEY(observation_id) REFERENCES automation_input_observation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
