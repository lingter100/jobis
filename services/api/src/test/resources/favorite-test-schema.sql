CREATE TABLE IF NOT EXISTS job_posting_bookmark (
  member_id BIGINT NOT NULL,
  posting_id VARCHAR(191) NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  title VARCHAR(500) NOT NULL,
  deadline_at TIMESTAMP(6),
  created_at TIMESTAMP(6) NOT NULL,
  PRIMARY KEY (member_id,posting_id),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
