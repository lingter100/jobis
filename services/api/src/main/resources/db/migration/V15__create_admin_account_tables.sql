-- 관리자 계정 발급·첫 로그인 비밀번호 변경·감사 로그 (WF-ADM-01, ADR-0072)

ALTER TABLE app_member
  MODIFY terms_agreed_at   DATETIME NULL COMMENT '이용약관 동의 시각 (UTC). USER는 가입 시 필수 동의. 발급한 ADMIN 계정은 NULL',
  MODIFY privacy_agreed_at DATETIME NULL COMMENT '개인정보 수집·이용 동의 시각 (UTC). USER는 가입 시 필수 동의. 발급한 ADMIN 계정은 NULL',
  ADD CONSTRAINT ck_member_agreement CHECK (role = 'ADMIN' OR (terms_agreed_at IS NOT NULL AND privacy_agreed_at IS NOT NULL));

ALTER TABLE member_credential
  ADD COLUMN password_change_required BOOLEAN NOT NULL DEFAULT FALSE
    COMMENT '비밀번호 변경 필요 여부. 발급한 관리자 계정의 초기 비밀번호면 TRUE이며, 변경 전에는 비밀번호 변경 외의 API를 거부한다'
    AFTER password_changed_at;

CREATE TABLE admin_audit_log (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '감사 로그 ID',
  actor_member_id  BIGINT       NOT NULL COMMENT '행위를 한 관리자 회원 ID',
  action           VARCHAR(40)  NOT NULL COMMENT '행위. 예: ADMIN_BOOTSTRAP, ADMIN_ACCOUNT_CREATE, ROLE_REVOKE, MEMBER_SUSPEND, NOTICE_PUBLISH',
  target_type      VARCHAR(30)  NOT NULL COMMENT '대상 종류. 예: MEMBER, NOTICE, FAQ, INQUIRY, COMMUNITY_POST',
  target_id        VARCHAR(64)  NOT NULL COMMENT '대상 ID. 공개 ID와 실행 ID(UUID)를 모두 담기 위해 문자열로 저장하고 FK를 두지 않는다',
  reason           VARCHAR(500) NULL     COMMENT '사유. 정지·강제 중단·삭제처럼 API가 필수로 검사하는 행위가 있다',
  detail_json      JSON         NULL     COMMENT '바뀐 공개 필드의 변경 전후 요약. 개인 본문·사이트 세션·원격 화면 내용은 넣지 않는다',
  created_at       DATETIME     NOT NULL COMMENT '행위 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_audit_target (target_type, target_id),
  KEY idx_audit_actor (actor_member_id, created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='관리자 행위 감사 로그 (WF-ADM-01). 추가 전용이며 API에는 수정·삭제 경로가 없다. DB 계정 권한 분리는 인프라 작업으로 진행한다';
