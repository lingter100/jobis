-- 중앙 지원 실행·승인·제출 원장. server-schema.sql → personal-schema.sql 다음 적용.
-- MySQL 8.0.16+ / UTC / ADR-0007·0010·0011.
-- 자동 지원은 EC2의 runner가 실행한다. runner는 DB 자격증명 없이 API를 통해 원장을 읽고 쓴다.
-- 승인은 사용자가 웹 승인 화면에서 확인한 payload에만 발급하며, 기기(PC)가 아니라 계정·지원·실행·payload에 묶는다.
-- 서버 트랜잭션과 runner 대조 순서는 execution-protocol.md.
-- 스냅샷·승인·제출 본문은 생성 후 수정 금지. 결과/근거 갱신과 보존 정책에 따른 삭제만 허용한다.

CREATE TABLE application_run (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('QUEUED','RUNNING','WAITING_USER','PAUSED','CANCELED','COMPLETED','FAILED','NEEDS_CHECK')),
  current_step VARCHAR(50),
  wait_reason VARCHAR(30) CHECK (wait_reason IN ('LOGIN','CAPTCHA','IDENTITY','MISSING_VALUE','CONSENT','REMOTE_VIEW_TIMEOUT'))
    COMMENT '사용자 처리 대기 이유. 로그인·CAPTCHA·본인인증은 원격 화면으로 사용자에게 넘긴다. REMOTE_VIEW_TIMEOUT은 원격 화면 미응답으로 대기 시간 초과',
  last_confirmed_step VARCHAR(50),
  lease_owner VARCHAR(100) COMMENT '실행권을 가진 runner 프로세스 식별자. NULL이면 아직 runner가 가져가지 않음(QUEUED)',
  lease_generation BIGINT NOT NULL DEFAULT 1 CHECK (lease_generation > 0)
    COMMENT '실행권 세대. runner가 실행권을 새로 받을 때마다 1 증가. 이전 세대의 이벤트는 상태를 바꾸지 못한다',
  lease_expires_at DATETIME(6) COMMENT '실행권 만료. runner가 실행 중 주기적으로 연장한다. 만료되면 확인 필요로 두고 새 사용자 승인 없이 제출을 잇지 않는다',
  last_event_seq BIGINT NOT NULL DEFAULT 0,
  error_code VARCHAR(50),
  started_at DATETIME(6),
  ended_at DATETIME(6),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  active_application CHAR(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS
    (CASE WHEN status IN ('QUEUED','RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK') THEN application_id ELSE NULL END) STORED,
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, id),
  UNIQUE (member_id, active_application),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id)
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
  payload_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  approved_at DATETIME(6) NOT NULL COMMENT '사용자가 웹 승인 화면에서 최종 내용을 확인하고 승인한 시각',
  expires_at DATETIME(6) NOT NULL,
  used_at DATETIME(6),
  invalidated_reason VARCHAR(30) CHECK (invalidated_reason IN
    ('EXPIRED','CONTENT_CHANGED','RUNNER_RESTARTED','SESSION_ENDED','TARGET_CHANGED','LOGOUT','CANCELED','RESTORED','LEASE_LOST'))
    COMMENT '무효 사유. RUNNER_RESTARTED: runner 재시작, SESSION_ENDED: 웹 승인 화면·실행 세션 종료, LEASE_LOST: 실행권 상실',
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, run_id, payload_id, id),
  FOREIGN KEY (member_id, application_id, run_id) REFERENCES application_run (member_id, application_id, id),
  FOREIGN KEY (member_id, application_id, payload_id) REFERENCES submission_payload (member_id, application_id, id),
  CHECK (expires_at > approved_at AND expires_at <= DATE_ADD(approved_at, INTERVAL 10 MINUTE))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE submission_record (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  application_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin,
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
  FOREIGN KEY (member_id, application_id, run_id, payload_id, approval_id)
    REFERENCES submission_approval (member_id, application_id, run_id, payload_id, id),
  CHECK ((submit_method = 'AUTO' AND approval_id IS NOT NULL AND run_id IS NOT NULL)
      OR (submit_method = 'MANUAL' AND approval_id IS NULL AND run_id IS NULL)),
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
