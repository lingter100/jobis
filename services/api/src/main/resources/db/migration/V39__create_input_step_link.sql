-- 이전 저장 건마다 다음 단계 작업은 하나뿐이다. 기존 입력/저장 원장은 변경하지 않는다.
CREATE TABLE automation_input_step_link (
  job_id CHAR(36) PRIMARY KEY,
  parent_draft_id CHAR(36) NOT NULL UNIQUE,
  execution_url VARCHAR(2048) NOT NULL,
  proof_json MEDIUMTEXT NOT NULL,
  proof_hash CHAR(64) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_step_link_job FOREIGN KEY(job_id) REFERENCES automation_input_job(id) ON DELETE CASCADE,
  CONSTRAINT fk_step_link_parent FOREIGN KEY(parent_draft_id) REFERENCES automation_draft_preparation(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
