-- 문의 답변 알림(V25)·커뮤니티 댓글 알림(V52) H2 검증용 notification 표만. notification-test-schema.sql의 같은 표와 정의를 같게 유지한다.
-- 다른 테스트가 job_posting_bookmark를 다른 칼럼으로 만들 수 있어 공고 즐겨찾기 표는 만들지 않는다.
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
