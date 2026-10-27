-- 공개 수집 작업은 출처별로 공유하고, 요청·조회 권한은 회원별로 분리한다.
CREATE TABLE application_form_check_job (
  job_id CHAR(64) NOT NULL PRIMARY KEY,
  source_key VARCHAR(200) NOT NULL,
  application_url VARCHAR(300) NOT NULL,
  state VARCHAR(20) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  lease_token CHAR(36) NULL,
  lease_until DATETIME(6) NULL,
  started_at DATETIME(6) NULL,
  available_at DATETIME(6) NOT NULL,
  observation_id CHAR(64) NULL,
  error_code VARCHAR(80) NULL,
  updated_at DATETIME(6) NOT NULL,
  CONSTRAINT ck_form_check_state CHECK (state IN ('queued','running','ready','failed')),
  KEY idx_form_check_claim (state,available_at,lease_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE application_form_check_request (
  request_id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  job_id CHAR(64) NOT NULL,
  purpose VARCHAR(20) NOT NULL,
  requested_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_form_check_owner (member_id,job_id,purpose),
  KEY idx_form_check_rate (member_id,requested_at),
  CONSTRAINT fk_form_check_member FOREIGN KEY (member_id) REFERENCES app_member(id),
  CONSTRAINT fk_form_check_job FOREIGN KEY (job_id) REFERENCES application_form_check_job(job_id),
  CONSTRAINT ck_form_check_purpose CHECK (purpose IN ('check','prepare_draft'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
