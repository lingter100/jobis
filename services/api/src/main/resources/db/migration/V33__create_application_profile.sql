-- 반복 이력의 현재 원문만 보관한다. 행 삭제·전체 비우기도 revision을 올린다.
CREATE TABLE application_profile (
  member_id BIGINT NOT NULL PRIMARY KEY,
  revision BIGINT NOT NULL CHECK (revision > 0),
  rows_json MEDIUMTEXT NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  FOREIGN KEY (member_id) REFERENCES app_member(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
