-- PC 실행 복구용 SQLite. 개인 문서·이력·전체 제출 스냅샷 원본은 중앙 서버에 둔다.
-- 하나의 설치에 journal 하나를 두고 계정/실행 소유권을 검사한다. 브라우저 프로필과 토큰은 별도 보호 저장소.
-- 연결마다 foreign_keys=ON. TEXT PK도 반드시 NOT NULL. ISO-8601 UTC, UUID는 앱에서 검증.
-- 로컬 기록은 서버 실행권을 대체하지 않는다. 미전달 의도/결과는 재실행 후 자동 제출하지 않는 근거다.
PRAGMA foreign_keys = ON;

CREATE TABLE local_run (
  run_id TEXT NOT NULL PRIMARY KEY,
  member_id INTEGER NOT NULL,
  device_id TEXT NOT NULL,
  boot_session_id TEXT NOT NULL,
  lease_generation INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK','CANCELED','COMPLETED','FAILED')),
  last_confirmed_step TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (member_id, run_id)
);
CREATE UNIQUE INDEX ux_local_run_active ON local_run ((1))
  WHERE status IN ('RUNNING','WAITING_USER','PAUSED','NEEDS_CHECK');

CREATE TABLE local_approval (
  approval_id TEXT NOT NULL PRIMARY KEY,
  member_id INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  payload_id TEXT NOT NULL,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  boot_session_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  invalidated_at TEXT,
  used_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (member_id, run_id, approval_id),
  FOREIGN KEY (member_id, run_id) REFERENCES local_run (member_id, run_id)
);

CREATE TABLE local_submit_intent (
  id TEXT NOT NULL PRIMARY KEY,
  member_id INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  approval_id TEXT NOT NULL UNIQUE,
  server_submission_id TEXT NOT NULL UNIQUE,
  click_issued_at TEXT,
  result_code TEXT NOT NULL CHECK (result_code IN ('INTENT_RECORDED','CONFIRMED','NEEDS_CHECK','FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (member_id, run_id, approval_id) REFERENCES local_approval (member_id, run_id, approval_id)
);

CREATE TABLE pending_run_event (
  event_id TEXT NOT NULL PRIMARY KEY,
  member_id INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  event_seq INTEGER NOT NULL CHECK (event_seq > 0),
  lease_generation INTEGER NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('STEP_CONFIRMED','PAUSED','SUBMIT_INTENT','RESULT_READY','NEEDS_CHECK','CANCELED')),
  result_code TEXT,
  acknowledged_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (member_id, run_id, event_seq),
  FOREIGN KEY (member_id, run_id) REFERENCES local_run (member_id, run_id)
);

CREATE TABLE temporary_file (
  id TEXT NOT NULL PRIMARY KEY,
  member_id INTEGER NOT NULL,
  run_id TEXT NOT NULL,
  managed_relative_path TEXT NOT NULL UNIQUE,
  content_hash TEXT NOT NULL CHECK (length(content_hash) = 64),
  purpose TEXT NOT NULL CHECK (purpose IN ('ATTACHMENT','EVIDENCE')),
  encrypted INTEGER NOT NULL CHECK (encrypted IN (0,1)),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (member_id, run_id) REFERENCES local_run (member_id, run_id),
  CHECK (purpose <> 'EVIDENCE' OR encrypted = 1)
);
PRAGMA user_version = 1;
