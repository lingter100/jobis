CREATE TABLE automation_draft_preparation (
  id CHAR(36) PRIMARY KEY,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  input_job_id CHAR(36) NOT NULL UNIQUE,
  preparation_json MEDIUMTEXT NOT NULL,
  preparation_hash CHAR(64) NOT NULL,
  state VARCHAR(24) NOT NULL,
  grant_json MEDIUMTEXT NULL,
  grant_hash CHAR(64) NULL,
  selection_json TEXT NULL,
  preview_hash CHAR(64) NULL,
  approval_request_hash CHAR(64) NULL,
  consume_hash CHAR(64) NULL,
  result_json TEXT NULL,
  result_hash CHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  CONSTRAINT chk_draft_state CHECK(state IN ('awaiting_approval','approved','consumed','saved_verified','saved_reference_verified','needs_review','revoked','expired')),
  CONSTRAINT fk_draft_member FOREIGN KEY(member_id) REFERENCES app_member(id),
  CONSTRAINT fk_draft_device FOREIGN KEY(device_id) REFERENCES pc_question_device(device_id) ON DELETE CASCADE,
  CONSTRAINT fk_draft_input FOREIGN KEY(input_job_id) REFERENCES automation_input_job(id) ON DELETE CASCADE
);

-- 기존 쓰기 결과는 변경하지 않고 읽기 전용 대조 이력을 추가한다.
CREATE TABLE automation_draft_recheck (
  id CHAR(36) PRIMARY KEY,
  draft_id CHAR(36) NOT NULL,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  approval_hash CHAR(64) NOT NULL,
  original_result_hash CHAR(64) NOT NULL,
  state VARCHAR(32) NOT NULL,
  lease_hash CHAR(64) NULL,
  result_json TEXT NULL,
  result_hash CHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  expires_at DATETIME(6) NOT NULL,
  KEY idx_recheck_queue(device_id,state,created_at),
  KEY idx_recheck_draft(draft_id,created_at),
  CONSTRAINT fk_recheck_draft FOREIGN KEY(draft_id) REFERENCES automation_draft_preparation(id) ON DELETE CASCADE,
  CONSTRAINT chk_recheck_state CHECK(state IN ('queued','running','readback_verified','readback_reference_verified','needs_review','expired','cancelled'))
);
ALTER TABLE automation_input_step_link ADD CONSTRAINT fk_step_link_parent FOREIGN KEY(parent_draft_id) REFERENCES automation_draft_preparation(id) ON DELETE CASCADE;
