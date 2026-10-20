-- 중앙 지원 실행·승인·제출 원장. server-schema.sql → personal-schema.sql 다음 적용.
-- MySQL 8.0.16+ / UTC / ADR-0007. 서버 트랜잭션·기기 인증·PC 검증은 execution-protocol.md.
-- 스냅샷·승인·제출 본문은 생성 후 수정 금지. 결과/근거 갱신과 보존 정책에 따른 삭제만 허용한다.

CREATE TABLE execution_device (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  installation_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(100),
  revoked_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, installation_id),
  FOREIGN KEY (member_id) REFERENCES member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE application_run (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  device_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('QUEUED','RUNNING','WAITING_USER','PAUSED','CANCELED','COMPLETED','FAILED','NEEDS_CHECK')),
  current_step VARCHAR(50),
  wait_reason VARCHAR(30),
  last_confirmed_step VARCHAR(50),
  lease_generation BIGINT NOT NULL DEFAULT 1 CHECK (lease_generation > 0),
  lease_expires_at DATETIME(6),
  last_event_seq BIGINT NOT NULL DEFAULT 0,
  error_code VARCHAR(50),
  started_at DATETIME(6),
  ended_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  active_application CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS
    (CASE WHEN status IN ('QUEUED','RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK') THEN application_id ELSE NULL END) STORED,
  active_device CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS
    (CASE WHEN status IN ('RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK') THEN device_id ELSE NULL END) STORED,
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, id, device_id),
  UNIQUE (member_id, active_application),
  UNIQUE (member_id, active_device),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id),
  FOREIGN KEY (member_id, device_id) REFERENCES execution_device (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE application_field_input (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  field_key VARCHAR(255) NOT NULL,
  field_label VARCHAR(255) NOT NULL,
  value_source VARCHAR(255),
  status VARCHAR(20) NOT NULL CHECK (status IN ('FILLED','NEEDS_USER','UNSUPPORTED')),
  note TEXT,
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, run_id) REFERENCES application_run (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE submission_payload (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  schema_version INT NOT NULL,
  capture_basis VARCHAR(20) NOT NULL CHECK (capture_basis IN ('SITE_VERIFIED','USER_REPORTED')),
  payload_json JSON NOT NULL COMMENT '전체 실제 입력값, 문항/문서/공고 버전, 대상 URL/직무, 첨부 해시/항목, 동의. 인증·숨김 토큰 제외',
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '규격 버전별 정규화 payload의 SHA-256. 필드 순서/공백 규칙도 계약으로 고정',
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, id),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id),
  CHECK (schema_version > 0 AND CHAR_LENGTH(content_hash) = 64)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE submission_approval (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  device_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  approved_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6),
  invalidated_reason VARCHAR(30) CHECK (invalidated_reason IN
    ('EXPIRED','CONTENT_CHANGED','APP_RESTARTED','TARGET_CHANGED','LOGOUT','DEVICE_REVOKED','CANCELED','RESTORED','LEASE_LOST')),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, run_id, device_id, payload_id, id),
  FOREIGN KEY (member_id, application_id, run_id, device_id) REFERENCES application_run (member_id, application_id, id, device_id),
  FOREIGN KEY (member_id, application_id, payload_id) REFERENCES submission_payload (member_id, application_id, id),
  CHECK (expires_at > approved_at AND expires_at <= DATE_ADD(approved_at, INTERVAL 10 MINUTE))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE submission_record (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  device_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  payload_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  approval_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
  submit_method VARCHAR(10) NOT NULL CHECK (submit_method IN ('AUTO','MANUAL')),
  idempotency_key CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  submitted_at DATETIME(6) NOT NULL COMMENT '제출 의도 기록 시각. 사이트 요청/접수 시각과 구분',
  result VARCHAR(24) NOT NULL CHECK (result IN ('INTENT_RECORDED','CONFIRMED','NEEDS_CHECK','FAILED')),
  evidence_type VARCHAR(30) CHECK (evidence_type IN ('RECEIPT_NO','COMPLETION_PAGE','HISTORY_PAGE')),
  receipt_no VARCHAR(255),
  evidence_storage_key VARCHAR(500),
  evidence_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin,
  evidence_verified_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (approval_id),
  UNIQUE (member_id, idempotency_key),
  FOREIGN KEY (member_id, application_id, payload_id) REFERENCES submission_payload (member_id, application_id, id),
  FOREIGN KEY (member_id, application_id, run_id, device_id, payload_id, approval_id)
    REFERENCES submission_approval (member_id, application_id, run_id, device_id, payload_id, id),
  CHECK ((submit_method = 'AUTO' AND approval_id IS NOT NULL AND run_id IS NOT NULL AND device_id IS NOT NULL)
      OR (submit_method = 'MANUAL' AND approval_id IS NULL AND run_id IS NULL AND device_id IS NULL)),
  CHECK (result <> 'CONFIRMED' OR (evidence_verified_at IS NOT NULL AND
    ((evidence_type = 'RECEIPT_NO' AND receipt_no IS NOT NULL AND CHAR_LENGTH(TRIM(receipt_no)) > 0)
     OR (evidence_type IN ('COMPLETION_PAGE','HISTORY_PAGE') AND evidence_storage_key IS NOT NULL AND CHAR_LENGTH(TRIM(evidence_storage_key)) > 0 AND evidence_hash IS NOT NULL AND CHAR_LENGTH(evidence_hash) = 64)))),
  CHECK (result <> 'CONFIRMED' OR evidence_type IS NOT NULL)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE submission_file (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  submission_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source_file_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin COMMENT '기록 보존용 원본 ID. 삭제 가능한 첨부에 FK를 두지 않는다',
  site_field_key VARCHAR(255) NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  storage_copy_key VARCHAR(500) NOT NULL COMMENT '별도 보존 객체. 원본 첨부 삭제가 이 사본을 지우지 않음',
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, submission_id, site_field_key),
  FOREIGN KEY (member_id, submission_id) REFERENCES submission_record (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE application_run_event (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_seq BIGINT NOT NULL CHECK (event_seq > 0),
  lease_generation BIGINT NOT NULL CHECK (lease_generation > 0),
  event_type VARCHAR(40) NOT NULL,
  result_code VARCHAR(50),
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, run_id, event_seq),
  FOREIGN KEY (member_id, run_id) REFERENCES application_run (member_id, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
