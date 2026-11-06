-- 174: 임대한 입력 작업은 재배정하지 않는다. 만료 시 실제 입력 여부 확인이 필요하다.
CREATE TABLE automation_input_step_link (
  job_id CHAR(36) PRIMARY KEY,
  parent_draft_id CHAR(36) NOT NULL UNIQUE,
  execution_url VARCHAR(2048) NOT NULL,
  proof_json MEDIUMTEXT NOT NULL,
  proof_hash CHAR(64) NOT NULL,
  created_at DATETIME(6) NOT NULL
);
CREATE TABLE automation_input_job (
  id CHAR(36) PRIMARY KEY,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  posting_id VARCHAR(200) NOT NULL,
  position_id VARCHAR(200) NOT NULL,
  target_json TEXT NOT NULL,
  target_hash CHAR(64) NOT NULL,
  state VARCHAR(24) NOT NULL,
  observation_id CHAR(36) NULL UNIQUE,
  approval_id CHAR(36) NULL UNIQUE,
  lease_hash CHAR(64) NULL,
  lease_until DATETIME(6) NULL,
  result_json MEDIUMTEXT NULL,
  result_hash CHAR(64) NULL,
  error_code VARCHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_input_job_member FOREIGN KEY(member_id) REFERENCES app_member(id),
  CONSTRAINT fk_input_job_device FOREIGN KEY(device_id) REFERENCES pc_question_device(device_id) ON DELETE CASCADE,
  CONSTRAINT fk_input_job_observation FOREIGN KEY(observation_id) REFERENCES automation_input_observation(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_job_approval FOREIGN KEY(approval_id) REFERENCES automation_input_approval(id) ON DELETE CASCADE
);

-- 174: 이전 승인과 부분 입력을 새 관찰의 승인으로 오해하지 않도록 회차별로 보관한다.
CREATE TABLE automation_input_round (
  job_id CHAR(36) NOT NULL,
  sequence_no INT NOT NULL,
  observation_id CHAR(36) NOT NULL,
  approval_id CHAR(36) NOT NULL UNIQUE,
  next_observation_id CHAR(36) NULL,
  state VARCHAR(16) NOT NULL,
  receipts_json MEDIUMTEXT NULL,
  transition_hash CHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  PRIMARY KEY(job_id,sequence_no),
  CONSTRAINT chk_input_round_sequence CHECK(sequence_no BETWEEN 1 AND 10),
  CONSTRAINT chk_input_round_state CHECK(state IN ('applying','reobserved','verified')),
  CONSTRAINT fk_input_round_job FOREIGN KEY(job_id) REFERENCES automation_input_job(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_round_observation FOREIGN KEY(observation_id) REFERENCES automation_input_observation(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_round_approval FOREIGN KEY(approval_id) REFERENCES automation_input_approval(id) ON DELETE CASCADE,
  CONSTRAINT fk_input_round_next FOREIGN KEY(next_observation_id) REFERENCES automation_input_observation(id) ON DELETE CASCADE
);
ALTER TABLE automation_input_step_link ADD CONSTRAINT fk_step_link_job FOREIGN KEY(job_id) REFERENCES automation_input_job(id) ON DELETE CASCADE;
