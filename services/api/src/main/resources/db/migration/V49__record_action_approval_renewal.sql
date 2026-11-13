-- 만료된 승인 재확인은 웹 회원이 요청한다. 이전 입력/저장 결과는 변경하지 않는다.
CREATE TABLE automation_action_approval_renewal (
  id CHAR(36) PRIMARY KEY,
  program_id CHAR(36) NOT NULL,
  job_id CHAR(36) NOT NULL,
  member_id BIGINT NOT NULL,
  device_id CHAR(36) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  previous_expires_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT fk_action_renewal_program FOREIGN KEY(program_id) REFERENCES automation_action_program(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
