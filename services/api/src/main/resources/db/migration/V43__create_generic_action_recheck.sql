-- 기존 입력·영수증은 수정하지 않고 읽기 전용 재조회 권한과 결과만 별도로 보관한다.
CREATE TABLE automation_action_recheck (
  id CHAR(36) PRIMARY KEY,
  program_id CHAR(36) NOT NULL,
  job_id CHAR(36) NOT NULL,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  snapshot_hash CHAR(64) NOT NULL,
  expected_json MEDIUMTEXT NOT NULL,
  state VARCHAR(24) NOT NULL,
  lease_hash CHAR(64) NULL,
  result_hash CHAR(64) NULL,
  result_json MEDIUMTEXT NULL,
  created_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  KEY idx_action_recheck_queue(device_id,state,created_at),
  KEY idx_action_recheck_job(job_id,created_at),
  CONSTRAINT fk_action_recheck_program FOREIGN KEY(program_id) REFERENCES automation_action_program(id) ON DELETE CASCADE,
  CONSTRAINT chk_action_recheck_state CHECK(state IN ('queued','running','readback_verified','needs_review','expired','cancelled'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
