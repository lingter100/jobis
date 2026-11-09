-- V48의 H2 통합 테스트용 스키마. MySQL 전용 문자셋·정렬·ENGINE만 제외한다.
CREATE TABLE career_interest (
  member_id BIGINT NOT NULL PRIMARY KEY,
  career_type VARCHAR(20) NULL,
  total_career_years INT NULL,
  revision BIGINT NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  CONSTRAINT chk_career_interest_type CHECK (career_type IN ('NEW','EXPERIENCED','BOTH')),
  CONSTRAINT chk_career_interest_years CHECK (total_career_years BETWEEN 1 AND 20),
  CONSTRAINT chk_career_interest_years_type
    CHECK (career_type IN ('EXPERIENCED','BOTH') OR total_career_years IS NULL),
  CONSTRAINT chk_career_interest_revision CHECK (revision > 0),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
CREATE TABLE interest_job_category (
  member_id BIGINT NOT NULL,
  job_category_name VARCHAR(50) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, job_category_name),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
CREATE TABLE interest_company (
  id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  company_name VARCHAR(100) NOT NULL,
  sort_order SMALLINT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  CONSTRAINT uk_interest_company_name UNIQUE (member_id, company_name),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
);
