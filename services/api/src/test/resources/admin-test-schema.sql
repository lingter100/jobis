CREATE TABLE IF NOT EXISTS admin_audit_log (
  id BIGINT NOT NULL AUTO_INCREMENT,
  actor_member_id BIGINT NOT NULL,
  action VARCHAR(40) NOT NULL,
  target_type VARCHAR(30) NOT NULL,
  target_id VARCHAR(64) NOT NULL,
  reason VARCHAR(500),
  detail_json VARCHAR(4000),
  created_at TIMESTAMP(6) NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (actor_member_id) REFERENCES app_member(id)
);

-- 개인정보 조회 기록(V27)의 H2 검증용 표. 여러 테스트가 정리 단계에서 회원을 지우므로 회원 FK는 두지 않는다
CREATE TABLE IF NOT EXISTS admin_privacy_access_log (
  id BIGINT NOT NULL AUTO_INCREMENT,
  admin_member_id BIGINT NOT NULL,
  action VARCHAR(30) NOT NULL,
  target_type VARCHAR(20),
  target_id BIGINT,
  detail_json VARCHAR(4000),
  client_ip VARCHAR(45),
  created_at TIMESTAMP(6) NOT NULL,
  PRIMARY KEY (id)
);
