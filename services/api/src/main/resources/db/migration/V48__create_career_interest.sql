-- 이력·관심기업 관리(/account/career)의 경력 구분·총 경력·관심 직무·관심 기업 (S15P31B103-324).
-- 학력·최근 직장은 지원용 이력(application_profile)에서 관리하므로 여기에 두지 않는다.
-- 설계 DDL의 job_category·기업 테이블은 아직 없으므로 직무는 고정 12개 이름, 기업은 이름으로 저장한다.

-- 화면 전체의 revision 기준 행. 첫 저장 때 만든다.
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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE interest_job_category (
  member_id BIGINT NOT NULL,
  job_category_name VARCHAR(50) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, job_category_name),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 기업명은 앞뒤 공백을 지우고 연속 공백을 하나로 줄여 저장한다. 정렬 규칙(ai_ci)으로 대소문자 차이도 중복으로 막는다.
CREATE TABLE interest_company (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  company_name VARCHAR(100) NOT NULL,
  sort_order SMALLINT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_interest_company_name (member_id, company_name),
  FOREIGN KEY (member_id) REFERENCES app_member(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
