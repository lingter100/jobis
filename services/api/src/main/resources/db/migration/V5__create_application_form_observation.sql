-- S15P31B103-158: 공개 지원 양식 관찰 원본만 추가 저장. 기존 자료를 갱신하지 않는다.
CREATE TABLE application_form_observation (
  observation_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_key VARCHAR(200) NOT NULL,
  form_revision CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  observed_at DATETIME(6) NOT NULL,
  payload LONGTEXT NOT NULL,
  created_at DATETIME(6) NOT NULL,
  PRIMARY KEY (observation_id),
  KEY idx_form_observation_source (source_key, observed_at),
  CONSTRAINT ck_form_observation_json CHECK (JSON_VALID(payload))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin
  COMMENT='공개 실제 지원 양식 관찰. 검수 승인·중앙 공고 연결·개인 답변과 분리';
