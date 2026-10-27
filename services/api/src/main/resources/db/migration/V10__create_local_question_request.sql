-- 172: 기존 관찰/공고 자료를 변경하지 않는 PC 문항 조회 요청 원장.
CREATE TABLE local_question_request (
  request_id CHAR(36) NOT NULL PRIMARY KEY,
  application_id CHAR(36) NOT NULL,
  binding_revision BIGINT NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  result_hash CHAR(64) NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_local_question_app(application_id,created_at),
  CONSTRAINT fk_local_question_workspace FOREIGN KEY(application_id) REFERENCES form_workspace(application_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
