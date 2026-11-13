-- H2: V12 기기 열 + V21 승인/관찰. 실제 MySQL 문자셋 검증은 별도다.
CREATE TABLE pc_question_device(device_id CHAR(36) PRIMARY KEY,member_id BIGINT,label VARCHAR(64),secret_hash CHAR(64) UNIQUE,code_hash CHAR(64) UNIQUE,source_hash CHAR(64),state VARCHAR(16),pairing_expires_at TIMESTAMP,expires_at TIMESTAMP,last_seen_at TIMESTAMP,created_at TIMESTAMP,
  FOREIGN KEY(member_id) REFERENCES app_member(id));
CREATE TABLE pc_question_job(job_id CHAR(36) PRIMARY KEY,device_id CHAR(36),state VARCHAR(24),expires_at TIMESTAMP NOT NULL,error_code VARCHAR(64),updated_at TIMESTAMP);
CREATE TABLE automation_input_observation (
  id CHAR(36) PRIMARY KEY, member_id BIGINT NOT NULL, device_id CHAR(36) NOT NULL,
  observation_hash CHAR(64) NOT NULL, target_hash CHAR(64) NOT NULL, payload MEDIUMTEXT NOT NULL,
  target_json TEXT NOT NULL, created_at TIMESTAMP NOT NULL, expires_at TIMESTAMP NOT NULL,
  FOREIGN KEY(member_id) REFERENCES app_member(id),
  FOREIGN KEY(device_id) REFERENCES pc_question_device(device_id) ON DELETE CASCADE);
CREATE TABLE automation_input_approval (
  id CHAR(36) PRIMARY KEY, member_id BIGINT NOT NULL, observation_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL, preview_hash CHAR(64) NOT NULL, payload MEDIUMTEXT NOT NULL,
  state VARCHAR(16) NOT NULL, created_at TIMESTAMP NOT NULL, expires_at TIMESTAMP NOT NULL, revoked_at TIMESTAMP,
  FOREIGN KEY(member_id) REFERENCES app_member(id),
  FOREIGN KEY(observation_id) REFERENCES automation_input_observation(id) ON DELETE CASCADE);
