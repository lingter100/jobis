-- 알림은 당시 사건을 보존한다. 즐겨찾기 해제와 공고 삭제 뒤에도 읽음 이력을 유지한다.
CREATE TABLE notification (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  notification_type VARCHAR(40) NOT NULL,
  posting_id VARCHAR(191) COLLATE utf8mb4_bin NOT NULL,
  deadline_at DATETIME(6) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  read_at DATETIME(6) NULL,
  CONSTRAINT ck_notification_type CHECK (notification_type = 'FAVORITE_DEADLINE'),
  CONSTRAINT fk_notification_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  UNIQUE KEY uk_notification_deadline_event (member_id, posting_id, deadline_at),
  INDEX idx_notification_member_created (member_id, created_at, id),
  INDEX idx_notification_member_unread (member_id, read_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
