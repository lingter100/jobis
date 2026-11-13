-- 관리자 개인정보 조회 기록(접속기록). 「개인정보의 안전성 확보조치 기준」 제8조 (WF-ADM-08, ADR-0088)
-- 처리자·일시·접속지(IP)·처리한 정보주체·수행 업무를 남긴다. 추가 전용이며 2년 보관 후 정리 작업이 지운다

CREATE TABLE admin_privacy_access_log (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '조회 기록 ID',
  admin_member_id  BIGINT       NOT NULL COMMENT '조회한 관리자 회원 ID',
  action           VARCHAR(30)  NOT NULL COMMENT '수행 업무. MEMBER_LIST | MEMBER_DETAIL | MEMBER_EMAIL_VIEW | INQUIRY_DETAIL',
  target_type      VARCHAR(20)  NULL     COMMENT '대상 종류. MEMBER | INQUIRY. 목록 조회는 NULL',
  target_id        BIGINT       NULL     COMMENT '대상 ID. 목록 조회는 NULL이고 결과 회원 ID는 detail_json에 남긴다',
  detail_json      JSON         NULL     COMMENT '조회 조건·결과 회원 ID·문의한 회원 ID. 이메일 원문·문의 본문은 넣지 않는다',
  client_ip        VARCHAR(45)  NULL     COMMENT '접속지 IP (IPv6 포함). 프록시 헤더를 반영한 값',
  created_at       DATETIME(6)  NOT NULL COMMENT '조회 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_privacy_access_created (created_at),
  KEY idx_privacy_access_admin (admin_member_id, created_at),
  CONSTRAINT ck_privacy_access_action CHECK (action IN ('MEMBER_LIST', 'MEMBER_DETAIL', 'MEMBER_EMAIL_VIEW', 'INQUIRY_DETAIL')),
  CONSTRAINT fk_privacy_access_admin FOREIGN KEY (admin_member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='관리자 개인정보 조회 기록. 추가 전용이며 API에는 수정·삭제 경로가 없다. 최고 관리자가 월 1회 이상 점검한다. DB 계정 권한 분리는 인프라 작업으로 진행한다';
