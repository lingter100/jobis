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
  queued_at DATETIME(6) NOT NULL COMMENT '대기열 등록 시각. QUEUED 작업은 이 순서로 runner에 배정한다',
  cancel_source VARCHAR(10) CHECK (cancel_source IN ('USER','ADMIN','SYSTEM'))
    COMMENT 'CANCELED의 주체. USER: 사용자 취소, ADMIN: 관리자 강제 중단(사유·수행자는 감사 로그), SYSTEM: 대기 시간 초과·로그아웃 등',
  current_step VARCHAR(50),
  wait_reason VARCHAR(30) CHECK (wait_reason IN ('LOGIN','CAPTCHA','IDENTITY','MISSING_VALUE','CONSENT','REMOTE_VIEW_TIMEOUT'))
    COMMENT '사용자 처리 대기 이유. 로그인·CAPTCHA·본인인증은 원격 화면으로 사용자에게 넘긴다. REMOTE_VIEW_TIMEOUT은 원격 화면 미응답으로 대기 시간 초과',
  last_confirmed_step VARCHAR(50),
  lease_owner VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin COMMENT '실행권을 가진 runner 식별자(runner_instance.id). NULL이면 아직 runner가 가져가지 않음(QUEUED)',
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
  active_member BIGINT GENERATED ALWAYS AS
    (CASE WHEN status IN ('QUEUED','RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK') THEN member_id ELSE NULL END) STORED
    COMMENT '사용자당 활성 실행 1개. 대기 중이거나 끝나지 않은 실행이 있으면 새 요청을 거부한다 (설계서 6.2)',
  UNIQUE (member_id, id),
  UNIQUE (member_id, application_id, id),
  UNIQUE (member_id, active_application),
  UNIQUE (active_member),
  FOREIGN KEY (member_id, application_id) REFERENCES application (member_id, id),
  FOREIGN KEY (lease_owner) REFERENCES runner_instance (id),
  CHECK (status <> 'CANCELED' OR cancel_source IS NOT NULL)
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


-- =====================================================================
-- 자동 지원 동의·사이트 세션·차단 기록 (ADR-0010, WF-AUTO-17~19)
-- =====================================================================

-- 원격 실행·사이트 세션 보관 안내에 대한 동의. 유효한 동의가 없으면 runner를 시작하지 않는다.
CREATE TABLE auto_apply_consent (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  consent_version VARCHAR(20) NOT NULL COMMENT '동의한 안내문 버전. 안내문이 바뀌면 다시 동의를 받는다',
  agreed_at DATETIME(6) NOT NULL,
  withdrawn_at DATETIME(6) COMMENT '철회 시각. 철회하면 새 실행을 시작하지 않는다',
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  active_member BIGINT GENERATED ALWAYS AS (CASE WHEN withdrawn_at IS NULL THEN member_id ELSE NULL END) STORED
    COMMENT '회원당 유효한 동의는 1건',
  UNIQUE (member_id, id),
  UNIQUE (active_member),
  FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 채용 사이트 로그인 세션의 메타데이터 (WF-AUTO-19).
-- 세션 본문(쿠키·저장소 상태)은 runner 전용 암호화 보관소(EC2 볼륨의 사용자·사이트별 파일, 키는 runner만 보유)에 둔다.
-- 이 표에는 세션 내용·파일 경로·키를 두지 않는다. runner는 API를 통해 상태만 보고한다.
-- 30일 미사용: runner 정리 작업이 파일을 삭제하고 보고하면 API가 REVOKED(IDLE_30D)로 바꾼다.
-- 연결 해제·탈퇴: API가 REVOKED로 바꾸고 runner에 즉시 삭제를 지시한다.
CREATE TABLE site_session (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  site_key VARCHAR(253) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('ACTIVE','EXPIRED','REVOKED'))
    COMMENT 'ACTIVE: 재사용 가능, EXPIRED: 사이트에서 만료돼 원격 화면 재로그인 필요, REVOKED: 해제·탈퇴·30일 미사용으로 삭제됨',
  last_used_at DATETIME(6) NOT NULL COMMENT '마지막으로 저장·재사용한 시각',
  expires_at DATETIME(6) NOT NULL COMMENT '자동 삭제 예정 시각 = 마지막 사용 + 30일',
  revoked_at DATETIME(6),
  revoke_reason VARCHAR(20) CHECK (revoke_reason IN ('USER_DISCONNECT','WITHDRAWAL','IDLE_30D','SITE_EXPIRED')),
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  active_site VARCHAR(253) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS
    (CASE WHEN status = 'ACTIVE' THEN site_key ELSE NULL END) STORED
    COMMENT '회원·사이트당 ACTIVE 세션은 1개',
  UNIQUE (member_id, id),
  UNIQUE (member_id, active_site),
  FOREIGN KEY (member_id) REFERENCES app_member (id),
  FOREIGN KEY (site_key) REFERENCES apply_site (site_key),
  CHECK (expires_at <= DATE_ADD(last_used_at, INTERVAL 30 DAY)),
  CHECK ((status = 'REVOKED') = (revoked_at IS NOT NULL AND revoke_reason IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- 사이트 차단·봇 탐지 기록 (WF-AUTO-18). 우회하지 않고 작업을 멈춘 사례를 사이트별로 남긴다.
CREATE TABLE site_block_event (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  member_id BIGINT NOT NULL,
  run_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  site_key VARCHAR(253) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  block_type VARCHAR(20) NOT NULL CHECK (block_type IN ('IP_BLOCKED','BOT_DETECTED','ABNORMAL_RESPONSE')),
  detected_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE (member_id, id),
  FOREIGN KEY (member_id, run_id) REFERENCES application_run (member_id, id),
  FOREIGN KEY (site_key) REFERENCES apply_site (site_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
