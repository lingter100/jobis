-- 살아 있는 같은 PC 세션의 재개 근거를 별도로 보존한다. 이전 입력 영수증은 수정하지 않는다.
CREATE TABLE automation_action_resume (
  id CHAR(36) PRIMARY KEY,
  program_id CHAR(36) NOT NULL,
  job_id CHAR(36) NOT NULL,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  previous_lease_hash CHAR(64) NOT NULL,
  renewed_lease_hash CHAR(64) NOT NULL,
  prior_result_json MEDIUMTEXT NULL,
  prior_program_result_hash CHAR(64) NULL,
  proof_json MEDIUMTEXT NOT NULL,
  next_sequence INT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  KEY idx_action_resume_job(job_id,created_at),
  CONSTRAINT fk_action_resume_program FOREIGN KEY(program_id) REFERENCES automation_action_program(id) ON DELETE CASCADE,
  CONSTRAINT chk_action_resume_sequence CHECK(next_sequence BETWEEN 1 AND 10000)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
