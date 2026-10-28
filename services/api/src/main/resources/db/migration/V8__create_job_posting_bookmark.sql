CREATE TABLE job_posting_bookmark (
  member_id BIGINT NOT NULL,
  posting_id VARCHAR(191) COLLATE utf8mb4_bin NOT NULL COMMENT '공개 공고 API의 문자열 ID',
  company_name VARCHAR(255) NOT NULL,
  title VARCHAR(500) NOT NULL,
  deadline_at DATETIME(6) NULL COMMENT '확인된 마감 시각 UTC. 수시·미상은 NULL',
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, posting_id),
  CONSTRAINT fk_bookmark_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  KEY idx_bookmark_posting (posting_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='계정별 즐겨찾기. 공고 원문이나 사이트 세션을 저장하지 않는다';
