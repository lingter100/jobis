-- 관리자 권한 단계·프로필·계정 해지 (WF-ADM-01, ADR-0086)
-- app_member에는 칼럼을 추가하지 않고 관리자 계정만 1:1로 갖는 표를 둔다

CREATE TABLE admin_profile (
  member_id    BIGINT       NOT NULL COMMENT '관리자 회원 ID (app_member.role = ADMIN)',
  admin_level  VARCHAR(20)  NOT NULL COMMENT '권한 단계. SUPER(최고 관리자: 관리자 계정 관리 포함) | OPERATOR(운영자: 공지·FAQ·문의·회원·신고)',
  real_name    VARCHAR(50)  NULL     COMMENT '실명. 새로 발급할 때는 필수이며, 이 표 도입 전 관리자만 NULL일 수 있다',
  department   VARCHAR(100) NULL     COMMENT '소속·직무. 새로 발급할 때는 필수',
  work_phone   VARCHAR(30)  NULL     COMMENT '업무 연락처 (선택). 해지하면 지운다',
  revoked_at   DATETIME     NULL     COMMENT '해지 시각 (UTC). NULL이 아니면 해지된 계정으로 되돌릴 수 없다. 해지 사유·처리자는 감사 로그에 남긴다',
  created_at   DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at   DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (member_id),
  KEY idx_admin_profile_level (admin_level, revoked_at),
  CONSTRAINT ck_admin_profile_level CHECK (admin_level IN ('SUPER', 'OPERATOR')),
  CONSTRAINT fk_admin_profile_member FOREIGN KEY (member_id) REFERENCES app_member (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='관리자 권한 단계와 프로필. 최고 관리자는 이용 중인 계정 기준 최소 1명을 유지한다';

-- 기존 관리자: 가장 먼저 만든 관리자(첫 관리자)는 최고 관리자, 나머지는 운영자
INSERT INTO admin_profile (member_id, admin_level, created_at, updated_at)
SELECT m.id,
       CASE WHEN m.id = f.first_id THEN 'SUPER' ELSE 'OPERATOR' END,
       UTC_TIMESTAMP(),
       UTC_TIMESTAMP()
FROM app_member m
CROSS JOIN (SELECT MIN(id) AS first_id FROM app_member WHERE role = 'ADMIN') f
WHERE m.role = 'ADMIN';
