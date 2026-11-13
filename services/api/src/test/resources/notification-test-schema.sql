-- V8·V9·V25·V52의 H2 통합 검증용 스키마. 실제 MySQL 문자셋·정렬·마이그레이션 검증은 별도 수행한다.
CREATE TABLE IF NOT EXISTS job_posting_bookmark (
  member_id BIGINT NOT NULL,
  posting_id VARCHAR(191) NOT NULL,
  title VARCHAR(500) NOT NULL,
  company_name VARCHAR(255) NOT NULL,
  deadline_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (member_id, posting_id),
  FOREIGN KEY (member_id) REFERENCES app_member (id)
);
CREATE TABLE IF NOT EXISTS notification (
  id CHAR(36) NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  notification_type VARCHAR(40) NOT NULL,
  posting_id VARCHAR(191),
  deadline_at DATETIME(6),
  inquiry_id BIGINT,
  post_id BIGINT,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  read_at DATETIME(6),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE (member_id, posting_id, deadline_at),
  CHECK (
    (notification_type = 'FAVORITE_DEADLINE' AND posting_id IS NOT NULL AND deadline_at IS NOT NULL)
    OR (notification_type = 'INQUIRY_ANSWERED' AND inquiry_id IS NOT NULL)
    OR (notification_type = 'COMMUNITY_COMMENT' AND post_id IS NOT NULL))
);
