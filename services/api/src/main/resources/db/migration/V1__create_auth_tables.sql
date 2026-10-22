CREATE TABLE app_member (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '회원 ID',
  email             VARCHAR(255) NOT NULL COMMENT '로그인 이메일. 소문자로 정규화하며 중복 불가',
  nickname          VARCHAR(30)  NOT NULL COMMENT '서비스 표시 이름. 중복 불가',
  role              VARCHAR(20)  NOT NULL DEFAULT 'USER' COMMENT '권한. USER | ADMIN',
  status            VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE' COMMENT '상태. ACTIVE | SUSPENDED | WITHDRAWN',
  suspended_at      DATETIME     NULL     COMMENT '정지 시각 (UTC)',
  suspend_reason    VARCHAR(500) NULL     COMMENT '정지 사유',
  terms_agreed_at   DATETIME     NOT NULL COMMENT '이용약관 동의 시각 (UTC)',
  privacy_agreed_at DATETIME     NOT NULL COMMENT '개인정보 수집·이용 동의 시각 (UTC)',
  created_at        DATETIME     NOT NULL COMMENT '가입 시각 (UTC)',
  updated_at        DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at        DATETIME     NULL     COMMENT '탈퇴 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_email (email),
  UNIQUE KEY uk_member_nickname (nickname),
  CONSTRAINT ck_member_status CHECK (status IN ('ACTIVE', 'SUSPENDED', 'WITHDRAWN')),
  CONSTRAINT ck_member_suspension CHECK ((status = 'SUSPENDED') = (suspended_at IS NOT NULL AND suspend_reason IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Jobis 자체 인증 회원';

CREATE TABLE member_credential (
  member_id             BIGINT       NOT NULL COMMENT '회원 ID',
  password_hash         VARCHAR(100) NOT NULL COMMENT 'BCrypt 해시. 비밀번호 원문 저장 금지',
  failed_login_attempts INT          NOT NULL DEFAULT 0 COMMENT '연속 로그인 실패 횟수',
  locked_until          DATETIME     NULL     COMMENT '임시 잠금 만료 시각 (UTC)',
  password_changed_at   DATETIME     NOT NULL COMMENT '최근 비밀번호 변경 시각 (UTC)',
  created_at            DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at            DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (member_id),
  CONSTRAINT fk_credential_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원 비밀번호 자격증명과 로그인 잠금 상태';

CREATE TABLE member_session (
  id                  BIGINT       NOT NULL AUTO_INCREMENT COMMENT '세션 ID',
  member_id           BIGINT       NOT NULL COMMENT '회원 ID',
  session_token_hash  CHAR(64)     NOT NULL COMMENT '256비트 불투명 세션 토큰의 SHA-256 해시',
  browser_label       VARCHAR(100) NULL     COMMENT '브라우저 User-Agent의 표시용 축약값',
  expires_at          DATETIME     NOT NULL COMMENT '세션 만료 시각 (UTC)',
  last_seen_at        DATETIME     NOT NULL COMMENT '최근 확인 시각 (UTC)',
  revoked_at          DATETIME     NULL     COMMENT '로그아웃·탈퇴·관리자 조치에 의한 폐기 시각',
  created_at          DATETIME     NOT NULL COMMENT '로그인 시각 (UTC)',
  updated_at          DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_session_token (session_token_hash),
  KEY idx_member_session_member (member_id, revoked_at, expires_at),
  CONSTRAINT fk_session_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Jobis 웹 로그인 세션. 쿠키 원문은 DB에 저장하지 않는다';
