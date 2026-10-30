CREATE TABLE member_password_reset (
  id BIGINT NOT NULL AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  consumed_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_password_reset_token (token_hash),
  KEY idx_member_password_reset_member (member_id, consumed_at, created_at),
  CONSTRAINT fk_member_password_reset_member
    FOREIGN KEY (member_id) REFERENCES app_member(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='비밀번호 재설정용 일회 토큰. 원문 토큰은 저장하지 않는다';
