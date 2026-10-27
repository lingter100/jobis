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
