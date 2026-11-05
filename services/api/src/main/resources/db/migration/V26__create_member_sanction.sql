-- 회원 제재: 경고·기간 정지·영구 정지와 이력, 기간 정지 자동 해제 (WF-ADM-08, ADR-0087)

ALTER TABLE app_member
  ADD COLUMN suspended_until DATETIME NULL COMMENT '정지 종료 시각 (UTC). 정지 상태에서 NULL이면 영구 정지. 지나면 자동 해제된다' AFTER suspend_reason,
  ADD CONSTRAINT ck_member_suspended_until CHECK (suspended_until IS NULL OR status = 'SUSPENDED');

CREATE TABLE member_sanction (
  id              BIGINT       NOT NULL AUTO_INCREMENT COMMENT '제재 기록 ID',
  member_id       BIGINT       NOT NULL COMMENT '제재 받은 회원 ID',
  sanction_type   VARCHAR(20)  NOT NULL COMMENT 'WARNING(경고, 이용 제한 없음) | SUSPEND_3D | SUSPEND_7D | SUSPEND_30D | PERMANENT',
  reason          VARCHAR(500) NOT NULL COMMENT '제재 사유',
  started_at      DATETIME     NOT NULL COMMENT '제재 시각 (UTC)',
  ends_at         DATETIME     NULL     COMMENT '기간 정지 종료 시각 (UTC). 경고·영구 정지는 NULL',
  created_by      BIGINT       NULL     COMMENT '제재한 관리자 회원 ID. 표 도입 전 정지를 옮긴 기록은 NULL',
  released_at     DATETIME     NULL     COMMENT '정지 해제 시각 (UTC). 경고는 NULL',
  released_by     BIGINT       NULL     COMMENT '해제한 관리자 회원 ID. 기간 만료 자동 해제·새 정지로 대체는 NULL',
  release_reason  VARCHAR(500) NULL     COMMENT '해제 사유. 예: 기간 만료, 새 정지로 대체, 관리자가 적은 사유',
  created_at      DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_sanction_member (member_id, started_at),
  KEY idx_sanction_expiry (released_at, ends_at),
  CONSTRAINT ck_sanction_type CHECK (sanction_type IN ('WARNING', 'SUSPEND_3D', 'SUSPEND_7D', 'SUSPEND_30D', 'PERMANENT')),
  CONSTRAINT ck_sanction_period CHECK ((ends_at IS NOT NULL) = (sanction_type IN ('SUSPEND_3D', 'SUSPEND_7D', 'SUSPEND_30D'))),
  CONSTRAINT fk_sanction_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_sanction_creator FOREIGN KEY (created_by) REFERENCES app_member (id),
  CONSTRAINT fk_sanction_releaser FOREIGN KEY (released_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원 제재 이력. 회원 상세의 제재 이력과 기간 정지 자동 해제가 이 표를 쓴다. 관리자 계정의 이용 중지는 담지 않는다';

-- 표 도입 전 정지된 일반 회원은 영구 정지 기록으로 옮긴다. 처리자는 알 수 없어 비워 둔다
INSERT INTO member_sanction (member_id, sanction_type, reason, started_at, created_at)
SELECT id, 'PERMANENT', suspend_reason, suspended_at, UTC_TIMESTAMP()
FROM app_member
WHERE status = 'SUSPENDED' AND role = 'USER';
