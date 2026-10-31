-- 자소서 저장은 자동입력 승인이 아니다. 답변 원문은 문서 revision으로 함께 관리한다.
CREATE TABLE cover_letter (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  title VARCHAR(300) NOT NULL,
  posting_ref VARCHAR(500),
  position_ref VARCHAR(500),
  items_json MEDIUMTEXT NOT NULL,
  item_count INT NOT NULL CHECK (item_count BETWEEN 0 AND 60),
  revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  deleted_at DATETIME(6),
  UNIQUE (member_id,id),
  FOREIGN KEY (member_id) REFERENCES app_member(id),
  INDEX idx_cover_letter_owner (member_id,deleted_at,updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
