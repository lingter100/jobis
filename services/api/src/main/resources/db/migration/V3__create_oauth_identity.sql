CREATE TABLE member_oauth_identity (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '외부 인증 식별자 ID',
  member_id         BIGINT       NOT NULL COMMENT '회원 ID',
  provider          VARCHAR(20)  NOT NULL COMMENT '외부 인증 제공자. GOOGLE',
  provider_subject  VARCHAR(255) NOT NULL COMMENT '제공자가 보장하는 불변 사용자 식별자. Google ID token의 sub',
  provider_email    VARCHAR(255) NOT NULL COMMENT '최근 검증된 제공자 이메일. 계정 병합 식별자로 사용하지 않음',
  email_verified    BOOLEAN      NOT NULL COMMENT '제공자가 이메일 검증을 확인했는지 여부',
  last_login_at     DATETIME     NOT NULL COMMENT '이 식별자로 최근 로그인한 시각 (UTC)',
  created_at        DATETIME     NOT NULL COMMENT '연결 시각 (UTC)',
  updated_at        DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_oauth_provider_subject (provider, provider_subject),
  UNIQUE KEY uk_member_oauth_member_provider (member_id, provider),
  CONSTRAINT fk_member_oauth_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT ck_member_oauth_provider CHECK (provider IN ('GOOGLE')),
  CONSTRAINT ck_member_oauth_verified CHECK (email_verified = TRUE)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원과 외부 OIDC 식별자의 명시적 연결. 이메일 일치만으로 자동 병합하지 않는다';

ALTER TABLE app_member COMMENT='Jobis 회원. 자체 비밀번호 또는 연결된 외부 식별자로 인증한다';
