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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
