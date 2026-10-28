ALTER TABLE app_member
  ADD COLUMN email_verified_at DATETIME(6) NULL COMMENT '현재 로그인 이메일의 소유 확인 시각 (UTC)' AFTER privacy_agreed_at;

UPDATE app_member member
JOIN member_oauth_identity identity
  ON identity.member_id = member.id
 AND identity.provider = 'GOOGLE'
 AND identity.email_verified = TRUE
 AND LOWER(identity.provider_email) = LOWER(member.email)
SET member.email_verified_at = identity.updated_at
WHERE member.email_verified_at IS NULL;

CREATE TABLE member_email_verification (
  id BIGINT NOT NULL AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  email_snapshot VARCHAR(255) NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  consumed_at DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_email_verification_token (token_hash),
  KEY idx_email_verification_member (member_id, created_at),
  CONSTRAINT fk_email_verification_member FOREIGN KEY (member_id) REFERENCES app_member(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='자체 이메일 소유 확인용 일회 토큰. 원문 토큰은 저장하지 않는다';

CREATE TABLE account_file_deletion (
  id BIGINT NOT NULL AUTO_INCREMENT,
  member_id BIGINT NOT NULL,
  storage_key VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL,
  completed_at DATETIME(6) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_account_file_deletion_key (storage_key),
  KEY idx_account_file_deletion_pending (completed_at, created_at),
  KEY idx_account_file_deletion_member (member_id, completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='탈퇴 후 암호화 파일 삭제를 중단 없이 재시도하는 대기열';
