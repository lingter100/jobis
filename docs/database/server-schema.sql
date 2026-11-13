-- =====================================================================
-- Jobis 서버 공통 DB 스키마 (MySQL)
--
-- 기준: ADR-0006 (MySQL), ADR-0003·0004·0007·0010·0011·0014·0019, 요구사항 명세서 v0.8
-- 대상: 공개 공고·기업·수집 이력, 최소 계정, 문의, 커뮤니티, 자동 지원 운영, 관리자
--       개인 자료는 이 파일 다음에 personal-schema.sql을 적용한다 (ADR-0007).
-- 버전: MySQL 8.0.16 이상 전제 (확인 필요)
--
-- 공통 규칙
--  - 시간은 모두 UTC로 저장한다. created_at·updated_at은 애플리케이션(JPA Auditing)이 기록한다.
--  - 상태 값은 VARCHAR + 애플리케이션 enum으로 관리한다. 허용 값은 컬럼 COMMENT에 적는다.
--  - 조회용 인덱스는 API 쿼리 확정 후 추가한다. (확인 필요)
-- =====================================================================


-- =====================================================================
-- ① 계정
-- =====================================================================

CREATE TABLE app_member (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '회원 ID',
  email             VARCHAR(255) NOT NULL COMMENT '로그인 이메일. 소문자로 정규화하며 중복 불가',
  nickname          VARCHAR(30)  NOT NULL COMMENT '서비스 표시 이름. 중복 불가',
  real_name_enc     VARCHAR(400) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '실명 암호문. 아이디 찾기 본인 확인용. 탈퇴 시 비운다 (ADR-0089, ADR-0159)',
  phone_number_enc  VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '휴대폰 번호 암호문. 숫자만 남긴 값을 잠근다. 인증하지 않은 값이며 탈퇴 시 비운다 (ADR-0089, ADR-0159)',
  phone_number_hash VARCHAR(73)  CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '휴대폰 번호 검색용 해시. <키 ID>:<HMAC-SHA256 64자>. 아이디 찾기 조회에만 쓰고 탈퇴 시 비운다 (ADR-0159)',
  role              VARCHAR(20)  NOT NULL DEFAULT 'USER' COMMENT '권한. USER | ADMIN. ADMIN 계정은 관리자가 발급하며 일반 회원을 승격하지 않는다. 발급·이용 중지는 admin_audit_log(ADMIN_ACCOUNT_CREATE·ROLE_REVOKE), 첫 관리자 생성은 ADMIN_BOOTSTRAP에 남긴다 (WF-ADM-01, ADR-0072)',
  status            VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE' COMMENT '상태. ACTIVE | SUSPENDED | WITHDRAWN. 정지 시 로그인·자동 지원 실행을 차단하고 진행 중 실행은 SYSTEM 중단한다 (WF-ADM-08)',
  suspended_at      DATETIME     NULL     COMMENT '정지 시각 (UTC)',
  suspend_reason    VARCHAR(500) NULL     COMMENT '정지 사유. 정지·해제의 수행자는 감사 로그에 남긴다',
  suspended_until   DATETIME     NULL     COMMENT '정지 종료 시각 (UTC). 정지 상태에서 NULL이면 영구 정지. 지나면 자동 해제된다 (ADR-0087)',
  terms_agreed_at   DATETIME     NULL     COMMENT '이용약관 동의 시각 (UTC). USER는 가입 시 필수 동의. 발급한 ADMIN 계정은 서비스 이용자가 아니므로 NULL',
  privacy_agreed_at DATETIME     NULL     COMMENT '개인정보 수집·이용 동의 시각 (UTC). USER는 가입 시 필수 동의. 발급한 ADMIN 계정은 NULL',
  email_verified_at DATETIME(6)  NULL     COMMENT '현재 로그인 이메일 소유 확인 시각 (UTC). 자체 메일 확인 또는 같은 Google 검증 이메일',
  created_at        DATETIME     NOT NULL COMMENT '가입 시각 (UTC)',
  updated_at        DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at        DATETIME     NULL     COMMENT '탈퇴 시각 (UTC). NULL이면 활성 회원. 탈퇴 즉시 접근·실행권을 차단하고 중앙 개인 자료 삭제와 runner의 사이트 세션 즉시 삭제를 진행한다 (WF-ACC-03)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_email (email),
  UNIQUE KEY uk_member_nickname (nickname),
  KEY idx_member_phone_hash (phone_number_hash),
  CONSTRAINT ck_member_status CHECK (status IN ('ACTIVE', 'SUSPENDED', 'WITHDRAWN')),
  CONSTRAINT ck_member_suspension CHECK ((status = 'SUSPENDED') = (suspended_at IS NOT NULL AND suspend_reason IS NOT NULL)),
  CONSTRAINT ck_member_suspended_until CHECK (suspended_until IS NULL OR status = 'SUSPENDED'),
  CONSTRAINT ck_member_agreement CHECK (role = 'ADMIN' OR (terms_agreed_at IS NOT NULL AND privacy_agreed_at IS NOT NULL)),
  CONSTRAINT ck_member_identity_encrypted CHECK ((real_name_enc IS NULL OR real_name_enc LIKE 'v1:%') AND (phone_number_enc IS NULL OR phone_number_enc LIKE 'v1:%')),
  CONSTRAINT ck_member_phone_hash CHECK ((phone_number_enc IS NULL) = (phone_number_hash IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Jobis 회원. 자체 비밀번호 또는 연결된 외부 식별자로 인증한다. 이름·휴대폰 번호는 아이디 찾기용으로만 받아 암호문으로 저장하고(ADR-0159) 광고 수신 동의는 받지 않는다 (WF-ACC-02, ADR-0089)';

CREATE TABLE member_credential (
  member_id             BIGINT       NOT NULL COMMENT '회원 ID',
  password_hash         VARCHAR(100) NOT NULL COMMENT 'BCrypt 해시. 비밀번호 원문 저장 금지',
  failed_login_attempts INT          NOT NULL DEFAULT 0 COMMENT '연속 로그인 실패 횟수',
  locked_until          DATETIME     NULL     COMMENT '임시 잠금 만료 시각 (UTC)',
  password_changed_at   DATETIME     NOT NULL COMMENT '최근 비밀번호 변경 시각 (UTC)',
  password_change_required BOOLEAN   NOT NULL DEFAULT FALSE COMMENT '비밀번호 변경 필요 여부. 발급한 관리자 계정의 초기 비밀번호면 TRUE이며, 변경 전에는 비밀번호 변경 외의 API를 거부한다 (ADR-0072)',
  created_at            DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at            DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (member_id),
  CONSTRAINT fk_credential_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원 비밀번호 자격증명과 로그인 잠금 상태';

CREATE TABLE member_oauth_identity (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '외부 인증 식별자 ID',
  member_id         BIGINT       NOT NULL COMMENT '회원 ID',
  provider          VARCHAR(20)  NOT NULL COMMENT '외부 인증 제공자. GOOGLE',
  provider_subject  VARCHAR(255) NOT NULL COMMENT '제공자가 보장하는 불변 사용자 식별자. Google ID token의 sub',
  provider_email    VARCHAR(255) NOT NULL COMMENT '최근 검증된 제공자 이메일. 계정 병합 식별자로 사용하지 않음',
  email_verified    BOOLEAN      NOT NULL COMMENT '제공자가 이메일 검증을 확인했는지 여부',
  last_login_at     DATETIME     NOT NULL COMMENT '이 식별자로 최근 로그인한 시각 (UTC)',
  created_at        DATETIME     NOT NULL COMMENT '연결 시각 (UTC)',
  updated_at        DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_oauth_provider_subject (provider, provider_subject),
  UNIQUE KEY uk_member_oauth_member_provider (member_id, provider),
  CONSTRAINT fk_member_oauth_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT ck_member_oauth_provider CHECK (provider IN ('GOOGLE')),
  CONSTRAINT ck_member_oauth_verified CHECK (email_verified = TRUE)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원과 외부 OIDC 식별자의 명시적 연결. 이메일 일치만으로 자동 병합하지 않는다';

CREATE TABLE member_session (
  id                  BIGINT       NOT NULL AUTO_INCREMENT COMMENT '세션 ID',
  member_id           BIGINT       NOT NULL COMMENT '회원 ID',
  session_token_hash  CHAR(64)     NOT NULL COMMENT '256비트 불투명 세션 토큰의 SHA-256 해시',
  browser_label       VARCHAR(100) NULL     COMMENT '브라우저 User-Agent의 표시용 축약값',
  expires_at          DATETIME     NOT NULL COMMENT '만료 시각 (UTC). 지나면 재로그인이 필요하다',
  last_seen_at        DATETIME     NOT NULL COMMENT '최근 확인 시각 (UTC). 현재 고정 만료 세션에서는 발급 시각으로 시작한다',
  revoked_at          DATETIME     NULL     COMMENT '폐기 시각 (UTC). 로그아웃·계정 전환·탈퇴 시 기록. NULL이면 유효',
  created_at          DATETIME     NOT NULL COMMENT '로그인 시각 (UTC)',
  updated_at          DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_session_token (session_token_hash),
  KEY idx_member_session_member (member_id, revoked_at, expires_at),
  CONSTRAINT fk_session_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Jobis 웹 로그인 세션. 쿠키 원문은 DB에 저장하지 않는다.
채용 사이트 로그인 세션과는 별개이며, 채용 사이트 세션은 자동 지원 실행기(runner)의 암호화 세션 보관소에만 둔다 (site_session은 메타데이터만).';

CREATE TABLE member_email_verification (
  id              BIGINT       NOT NULL AUTO_INCREMENT COMMENT '이메일 인증 요청 ID',
  member_id       BIGINT       NOT NULL COMMENT '회원 ID',
  email_snapshot  VARCHAR(255) NOT NULL COMMENT '요청 당시 정규화 이메일',
  token_hash      CHAR(64)     NOT NULL COMMENT '256비트 일회 토큰의 SHA-256 해시',
  expires_at      DATETIME(6)  NOT NULL COMMENT '만료 시각 (UTC)',
  consumed_at     DATETIME(6)  NULL     COMMENT '확인·재발송·발송 실패로 사용 종료된 시각',
  created_at      DATETIME(6)  NOT NULL COMMENT '요청 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_email_verification_token (token_hash),
  KEY idx_email_verification_member (member_id, created_at),
  CONSTRAINT fk_email_verification_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='자체 이메일 소유 확인용 일회 토큰. 원문 토큰은 저장하지 않는다';

CREATE TABLE signup_email_verification (
  id            BIGINT       NOT NULL AUTO_INCREMENT COMMENT '회원가입 이메일 인증 요청 ID',
  email         VARCHAR(255) NOT NULL COMMENT '가입할 정규화 이메일',
  token_hash    CHAR(64)     NOT NULL COMMENT '256비트 일회 토큰의 SHA-256 해시',
  expires_at    DATETIME(6)  NOT NULL COMMENT '만료 시각 (UTC)',
  consumed_at   DATETIME(6)  NULL     COMMENT '가입 완료·재발급·발송 실패로 사용 종료된 시각',
  created_at    DATETIME(6)  NOT NULL COMMENT '발급 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_signup_email_verification_token (token_hash),
  KEY idx_signup_email_verification_email (email, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원 생성 전 이메일 소유 확인용 일회 토큰. 원문 토큰은 저장하지 않는다';

CREATE TABLE member_password_reset (
  id            BIGINT      NOT NULL AUTO_INCREMENT COMMENT '비밀번호 재설정 요청 ID',
  member_id     BIGINT      NOT NULL COMMENT '로컬 비밀번호 자격증명이 있는 회원 ID',
  token_hash    CHAR(64)    NOT NULL COMMENT '256비트 일회 토큰의 SHA-256 해시',
  expires_at    DATETIME(6) NOT NULL COMMENT '만료 시각 (UTC)',
  consumed_at   DATETIME(6) NULL     COMMENT '완료·재발급·발송 실패로 사용 종료된 시각',
  created_at    DATETIME(6) NOT NULL COMMENT '발급 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_password_reset_token (token_hash),
  KEY idx_member_password_reset_member (member_id, consumed_at, created_at),
  CONSTRAINT fk_member_password_reset_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='비밀번호 재설정용 일회 토큰. 원문 토큰은 저장하지 않는다';

CREATE TABLE account_file_deletion (
  id            BIGINT       NOT NULL AUTO_INCREMENT COMMENT '삭제 작업 ID',
  member_id     BIGINT       NOT NULL COMMENT '탈퇴 회원 ID. 비식별 회원 행과 FK로 묶지 않는다',
  storage_key   VARCHAR(512) NOT NULL COMMENT '비공개 저장소 상대 암호문 키',
  attempts      INT          NOT NULL DEFAULT 0 COMMENT '삭제 시도 횟수',
  created_at    DATETIME(6)  NOT NULL COMMENT '대기열 생성 시각 (UTC)',
  completed_at  DATETIME(6)  NULL     COMMENT '암호문 삭제 완료 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_account_file_deletion_key (storage_key),
  KEY idx_account_file_deletion_pending (completed_at, created_at),
  KEY idx_account_file_deletion_member (member_id, completed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='탈퇴 후 암호화 파일 삭제 실패를 재시도하는 대기열';


-- =====================================================================
-- ① 기업·공고
-- =====================================================================

CREATE TABLE company (
  id                        BIGINT       NOT NULL AUTO_INCREMENT COMMENT '기업 ID',
  name                      VARCHAR(100) NOT NULL COMMENT '기업명 (원문 표기)',
  normalized_name           VARCHAR(100) NOT NULL COMMENT '중복 판단용 기업명. 공백·(주)·㈜ 등 법인 표기를 제거한 값',
  business_registration_no  VARCHAR(10)  NULL     COMMENT '사업자등록번호 10자리 (숫자만). 출처가 제공할 때만 저장. NULL이면 미확인',
  headquarters_address      VARCHAR(255) NULL     COMMENT '본사 소재지. 공고의 근무지와 다르다. 출처가 제공할 때만 저장',
  company_type              VARCHAR(20)  NULL     COMMENT '기업형태. LARGE(대기업) | PUBLIC(공기업) | MID_SIZED(중견기업) | OTHER(기타). NULL이면 분류 근거 없음(미확인)',
  homepage_url              VARCHAR(500) NULL     COMMENT '기업 홈페이지 주소',
  merged_into_id            BIGINT       NULL     COMMENT '관리자가 중복 기업을 병합했을 때 대표 기업 ID. NULL이면 대표 기업. 자기 자신을 가리킬 수 없다(API 검증) (WF-ADM-07)',
  merged_at                 DATETIME     NULL     COMMENT '병합 시각 (UTC). 병합·보정 이력은 감사 로그에 남긴다',
  created_at                DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at                DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_company_brn (business_registration_no),
  KEY idx_company_normalized_name (normalized_name),
  CONSTRAINT fk_company_merged_into FOREIGN KEY (merged_into_id) REFERENCES company (id),
  CONSTRAINT ck_company_merge CHECK ((merged_into_id IS NULL) = (merged_at IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='기업. 공고 수집 시 함께 생성·갱신된다.
중복 판단 순서: 1) 사업자등록번호가 같으면 같은 기업
               2) 번호가 없으면 normalized_name + headquarters_address(시·구)가 같으면 같은 기업
               3) 이름만 같고 소재지를 모르거나 다르면 자동 병합하지 않고, 해당 공고를 NEEDS_REVIEW로 둔다 (WF-SRC-10)
이름이 같은 다른 기업이 있을 수 있으므로 name에는 UNIQUE를 걸지 않는다.
병합된 기업(merged_into_id 있음)의 공고는 대표 기업으로 조회한다. 병합 대상을 다시 병합하지 않도록 API가 대표 기업만 가리키게 한다.';

CREATE TABLE job_category (
  id          BIGINT      NOT NULL AUTO_INCREMENT COMMENT '직무 분류 ID',
  name        VARCHAR(50) NOT NULL COMMENT '직무 분류명. 예: IT·인터넷, 경영·사무 (와이어프레임 12종)',
  sort_order  SMALLINT    NOT NULL COMMENT '화면 표시 순서',
  created_at  DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at  DATETIME    NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_category_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='직무 분류 기준 데이터. 공고 필터·관심 직무에서 공통으로 사용한다';

CREATE TABLE job_posting (
  id                  BIGINT        NOT NULL AUTO_INCREMENT COMMENT '공고 ID (서비스 내부 식별자)',
  company_id          BIGINT        NOT NULL COMMENT '기업 ID',
  crawl_source_id     BIGINT        NULL     COMMENT '수집 출처 ID. 수동 등록 공고는 NULL. crawl_source가 뒤에 정의되므로 FK는 ② 수집 끝에서 ALTER로 추가한다',
  origin              VARCHAR(10)   NOT NULL DEFAULT 'COLLECTED' COMMENT '공고 출처. COLLECTED(자동 수집) | MANUAL(수집 실패 공고를 관리자가 수동 등록, 화면에 출처 "수동" 표시) (WF-ADM-05)',
  registered_by       BIGINT        NULL     COMMENT '수동 등록한 관리자 회원 ID. MANUAL이면 필수',
  manual_reason       VARCHAR(500)  NULL     COMMENT '수동 등록 사유. MANUAL이면 필수',
  normalized_source_url VARBINARY(1500) NOT NULL COMMENT '정규화한 원문 URL의 UTF-8 바이트. 수동 등록 공고를 나중에 자동 수집하면 이 값으로 기존 공고를 찾아 출처만 연결하고 새로 만들지 않는다',
  manual_url          VARBINARY(1500) GENERATED ALWAYS AS (CASE WHEN origin = 'MANUAL' THEN normalized_source_url ELSE NULL END) STORED
                      COMMENT '수동 등록 공고의 원문 URL 중복 방지용',
  source_posting_key  VARBINARY(1500)  NOT NULL COMMENT '출처 ID 또는 정규화 URL의 UTF-8 바이트(최대 1500바이트). 경로·쿼리 대소문자는 보존한다. 재수집 중복 판단에 사용 (WF-SRC-06)',
  source_url          VARCHAR(1000) NOT NULL COMMENT '공고 원문 URL',
  apply_url           VARCHAR(1000) NULL     COMMENT '지원 사이트 URL. NULL이면 미확인',
  title               VARCHAR(300)  NOT NULL COMMENT '공고 제목',
  description         MEDIUMTEXT    NULL     COMMENT '상세 요강 본문',
  qualification       TEXT          NULL     COMMENT '자격요건',
  preferred           TEXT          NULL     COMMENT '우대사항',
  work_location       VARCHAR(255)  NULL     COMMENT '근무지. 기업 본사 소재지와 구분한다',
  deadline_type       VARCHAR(20)   NULL     COMMENT '마감 방식. FIXED(마감일 있음) | ROLLING(수시채용) | UNTIL_FILLED(채용 시 마감). NULL이면 미확인',
  start_at            DATETIME      NULL     COMMENT '접수 시작 (UTC). NULL이면 미확인',
  start_precision     VARCHAR(10)   NULL     COMMENT 'start_at 정밀도. DATETIME | DATE. DATE이면 원문 시간대 기준 그날 00:00을 UTC로 변환해 저장하고, 화면에는 날짜만 표시한다',
  end_at              DATETIME      NULL     COMMENT '접수 마감 (UTC). NULL이면 미확인 또는 마감일 없음(deadline_type 참고)',
  end_precision       VARCHAR(10)   NULL     COMMENT 'end_at 정밀도. DATETIME | DATE. 원문에 시각이 없으면 DATE로 두고 23:59로 임의 확정하지 않는다 (WF-NFR-05)',
  source_timezone     VARCHAR(40)   NULL     COMMENT '원문 일정의 시간대 (IANA 이름, 예: Asia/Seoul). NULL이면 미확인',
  visibility          VARCHAR(12)   NOT NULL DEFAULT 'VISIBLE' COMMENT '관리자 게시 관리. VISIBLE | HIDDEN(검토 등으로 일시 숨김, 다시 게시 가능) | UNPUBLISHED(게시 중단). VISIBLE이 아니면 목록·달력·상세에서 보이지 않으며 개인 자소서의 공고 연결은 유지한다. 수집 상태(status)와 섞지 않는다 (WF-ADM-06)',
  status              VARCHAR(20)   NOT NULL COMMENT '게시·수집 상태. PUBLISHED(검증 통과·게시) | NEEDS_REVIEW(확인 필요) | CLOSED(마감) | SOURCE_UNREACHABLE(원문 접근 실패). 접근 실패만으로 CLOSED 처리하지 않는다 (WF-SRC-08)',
  version             INT           NOT NULL DEFAULT 1 COMMENT '공고 버전. 재수집으로 일정·요강·직무·문항이 바뀌면 1 증가 (WF-SRC-07)',
  first_collected_at  DATETIME      NOT NULL COMMENT '최초 수집 시각 (UTC). 수동 등록이면 등록 시각',
  last_collected_at   DATETIME      NOT NULL COMMENT '최근 성공 수집 시각 (UTC). 수집 실패 시 갱신하지 않는다 (WF-SRC-11)',
  created_at          DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at          DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at          DATETIME      NULL     COMMENT '삭제 시각 (UTC). 게시 중단 등으로 숨긴 공고. 개인 자소서·지원 기록이 계속 참조하므로 행은 지우지 않는다',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_posting_source (crawl_source_id, source_posting_key),
  UNIQUE KEY uk_job_posting_manual_url (manual_url),
  KEY idx_job_posting_normalized_url (normalized_source_url),
  CONSTRAINT fk_job_posting_company FOREIGN KEY (company_id) REFERENCES company (id),
  CONSTRAINT fk_job_posting_registered_by FOREIGN KEY (registered_by) REFERENCES app_member (id),
  CONSTRAINT ck_job_posting_origin CHECK (
    (origin = 'COLLECTED' AND crawl_source_id IS NOT NULL)
    OR (origin = 'MANUAL' AND registered_by IS NOT NULL AND manual_reason IS NOT NULL)),
  CONSTRAINT ck_job_posting_visibility CHECK (visibility IN ('VISIBLE', 'HIDDEN', 'UNPUBLISHED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='채용공고. 자동 수집·검증을 통과한 공고를 저장한다. 운영자가 정상 공고를 수작업으로 등록하지 않는다.
수동 등록은 수집 자체가 실패한 공고에만 쓴다(origin = MANUAL). 같은 공고가 이후 수집되면 crawl_source_id·source_posting_key를 채워 연결하고
origin은 MANUAL로 유지한다(화면: 수동 등록 → 수집 연결). 수동 입력값은 보정값처럼 보호하며 원문 값과 다르면 NEEDS_REVIEW로 둔다 (WA-39).
조회수·즐겨찾기 수 등 집계 지표는 집계 정책이 없어 저장하지 않는다. 즐겨찾기는 회원별 중앙 개인 영역에 저장한다 (WF-JOB-06).
채용형태(신입·경력·인턴)는 직무 단위(job_posting_position)에 두고, 공고 목록 필터는 직무 값을 모아 계산한다.';

CREATE TABLE job_posting_position (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '모집 직무 ID',
  job_posting_id   BIGINT       NOT NULL COMMENT '공고 ID',
  name             VARCHAR(200) NOT NULL COMMENT '모집 직무명 (원문 표기)',
  job_category_id  BIGINT       NULL     COMMENT '직무 분류 ID. NULL이면 미분류',
  employment_type  VARCHAR(20)  NULL     COMMENT '채용형태. NEW(신입) | EXPERIENCED(경력) | INTERN(인턴) | CONTRACT(계약직). NULL이면 미확인',
  question_status  VARCHAR(20)  NOT NULL COMMENT '자소서 문항 확인 상태. CONFIRMED(문항 있음) | NONE(문항 없음 확인) | UNKNOWN(비공개·로그인 후 확인 등 미확인). 미확인을 문항 없음으로 표시하지 않는다 (WF-JOB-05)',
  sort_order       SMALLINT     NOT NULL COMMENT '공고 안에서의 직무 순서',
  created_at       DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at       DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_position_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_position_job_category FOREIGN KEY (job_category_id) REFERENCES job_category (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고의 모집 직무. 한 공고에 여러 직무가 있을 수 있다. 자소서 문항은 직무 단위로 연결된다';

CREATE TABLE job_posting_question (
  id                   BIGINT    NOT NULL AUTO_INCREMENT COMMENT '자소서 문항 ID',
  position_id          BIGINT    NOT NULL COMMENT '모집 직무 ID',
  sort_order           SMALLINT  NOT NULL COMMENT '문항 순서 (원문 순서 유지)',
  question             TEXT      NOT NULL COMMENT '질문 원문',
  limit_value          INT       NULL     COMMENT '분량 제한 값. NULL이면 원문에 제한 표기가 없어 미확인으로 안내한다',
  limit_unit           VARCHAR(10) NULL   COMMENT '제한 단위. CHAR(글자) | BYTE(바이트). 바이트 제한을 글자 수로 대신하지 않는다 (WF-NFR-05)',
  includes_whitespace  BOOLEAN   NULL     COMMENT '공백 포함 여부. NULL이면 미확인',
  created_at           DATETIME  NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at           DATETIME  NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_question_order (position_id, sort_order),
  CONSTRAINT fk_question_position FOREIGN KEY (position_id) REFERENCES job_posting_position (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='모집 직무별 자소서 문항과 작성 조건 (WF-SRC-05)';

CREATE TABLE job_posting_tag (
  id              BIGINT      NOT NULL AUTO_INCREMENT COMMENT '공고 특징 ID',
  job_posting_id  BIGINT      NOT NULL COMMENT '공고 ID',
  name            VARCHAR(50) NOT NULL COMMENT '특징 문구. 예: 채용 연계형, 영어성적 필요 없음',
  created_at      DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_posting_tag (job_posting_id, name),
  CONSTRAINT fk_tag_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고 카드에 표시하는 특징 뱃지. 표시 전용이며 필터에 쓰지 않는다.
인턴 공고는 일반 공고와 같은 구조로 다루며(SRS 4장) 별도 인턴 조건 표를 두지 않는다.';

-- =====================================================================
-- ② 수집
-- 담당: services/ai (수집). 수집 담당 검토 (확인 필요)
-- =====================================================================

CREATE TABLE crawl_source (
  id                      BIGINT       NOT NULL AUTO_INCREMENT COMMENT '수집 출처 ID',
  name                    VARCHAR(100) NOT NULL COMMENT '출처 사이트 이름',
  base_url                VARCHAR(500) NOT NULL COMMENT '출처 사이트 기본 주소',
  enabled                 BOOLEAN      NOT NULL COMMENT '수집 사용 여부. FALSE이면 주기 수집에서 제외한다',
  crawl_interval_minutes  INT          NULL     COMMENT '수집 주기(분). NULL이면 미정. 값은 V-01 검증 후 정한다',
  request_delay_ms        INT          NULL     COMMENT '요청 간격(밀리초). 출처에 부담을 주지 않도록 요청 사이에 기다린다 (WF-SRC-12). NULL이면 미정',
  max_retry               TINYINT      NULL     COMMENT 'URL당 최대 재시도 횟수. 무한 재시도하지 않는다 (WF-SRC-12). NULL이면 미정',
  created_at              DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at              DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_crawl_source_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고 수집 출처 설정. 운영자가 출처를 켜고 끄며, 실행 기록(crawl_run)과 연결된다.
자소설닷컴은 화면 참고 서비스이며 수집 대상으로 자동 확정하지 않는다 (명세서 1.2).';

CREATE TABLE crawl_run (
  id               BIGINT      NOT NULL AUTO_INCREMENT COMMENT '수집 실행 ID',
  crawl_source_id  BIGINT      NOT NULL COMMENT '수집 출처 ID',
  trigger_type     VARCHAR(20) NOT NULL COMMENT '실행 계기. SCHEDULED(주기 실행) | MANUAL(운영자 재실행)',
  status           VARCHAR(20) NOT NULL COMMENT '실행 상태. RUNNING | SUCCEEDED(전체 성공) | PARTIAL(일부 URL 실패) | FAILED(실행 자체 실패)',
  started_at       DATETIME    NOT NULL COMMENT '시작 시각 (UTC)',
  finished_at      DATETIME    NULL     COMMENT '종료 시각 (UTC). NULL이면 실행 중',
  discovered_count INT         NOT NULL DEFAULT 0 COMMENT '발견한 공고 URL 수',
  created_count    INT         NOT NULL DEFAULT 0 COMMENT '신규 등록한 공고 수',
  updated_count    INT         NOT NULL DEFAULT 0 COMMENT '변경을 반영한 공고 수 (버전 증가)',
  failed_count     INT         NOT NULL DEFAULT 0 COMMENT '실패하거나 확인 필요로 분리한 URL 수',
  error_message    TEXT        NULL     COMMENT '실행 자체가 실패한 경우의 오류 내용. URL별 오류는 crawl_run_item에 기록',
  attempt_count    INT         NOT NULL DEFAULT 1 COMMENT '이 실행의 시도 횟수. 실행권이 만료돼 다시 가져가면 1 증가',
  lease_owner      VARCHAR(100) NULL    COMMENT '실행권을 가진 수집기 프로세스 식별자. NULL이면 아무도 실행하지 않음',
  lease_expires_at DATETIME    NULL     COMMENT '실행권 만료 시각 (UTC). 수집기는 실행 중 주기적으로 연장하고,
지나면 다른 수집기가 이어받을 수 있다. 같은 작업이 겹쳐 실행되지 않게 한다 (시스템 설계서 4장)',
  created_at       DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at       DATETIME    NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_crawl_run_source FOREIGN KEY (crawl_source_id) REFERENCES crawl_source (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='수집 실행 1회의 기록. 실행 시각·대상·결과를 남긴다 (WF-SRC-02).
한 출처의 실패가 다른 출처의 실행을 멈추지 않도록 출처마다 별도 실행으로 기록한다 (WF-SRC-12).';

CREATE TABLE crawl_run_item (
  id              BIGINT        NOT NULL AUTO_INCREMENT COMMENT '실행 항목 ID',
  crawl_run_id    BIGINT        NOT NULL COMMENT '수집 실행 ID',
  url             VARCHAR(1000) NOT NULL COMMENT '처리한 공고 URL',
  job_posting_id  BIGINT        NULL     COMMENT '결과로 연결된 공고 ID. 공고를 만들지 못한 실패는 NULL',
  result          VARCHAR(20)   NOT NULL COMMENT '처리 결과. CREATED(신규) | UPDATED(변경 반영) | UNCHANGED(변경 없음) | NEEDS_REVIEW(검증 실패·확인 필요) | FAILED(읽기 실패)',
  error_code      VARCHAR(50)   NULL     COMMENT '실패 원인 코드. 예: TIMEOUT, BLOCKED, AUTH_REQUIRED, PARSE_FAILED, MISSING_REQUIRED',
  error_message   TEXT          NULL     COMMENT '실패 상세 내용. 운영자가 원인을 보고 재수집·보정·보류를 판단한다 (WF-SRC-10)',
  retry_count     TINYINT       NOT NULL DEFAULT 0 COMMENT '이 URL의 재시도 횟수. crawl_source.max_retry를 넘지 않는다',
  created_at      DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at      DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_run_item_run FOREIGN KEY (crawl_run_id) REFERENCES crawl_run (id),
  CONSTRAINT fk_run_item_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='수집 실행 안에서 공고 URL 하나의 처리 결과. 어떤 공고가 왜 실패했는지 확인하는 데 쓴다.
네트워크 오류·접근 실패만으로 공고를 마감 처리하지 않는다 (WF-SRC-08).';

CREATE TABLE crawl_document (
  id                 BIGINT        NOT NULL AUTO_INCREMENT COMMENT '원문 문서 ID',
  crawl_run_item_id  BIGINT        NOT NULL COMMENT '이 문서를 읽은 실행 항목 ID',
  job_posting_id     BIGINT        NULL     COMMENT '연결된 공고 ID. 공고를 만들지 못한 경우 NULL',
  document_type      VARCHAR(10)   NOT NULL COMMENT '문서 형식. HTML | PDF | IMAGE',
  source_url         VARCHAR(1000) NOT NULL COMMENT '문서 원본 주소',
  content_hash       CHAR(64)      NOT NULL COMMENT '원문 내용의 SHA-256. 이전 수집과 같으면 변경 없음으로 판단한다',
  content_text       LONGTEXT      NULL     COMMENT 'HTML 원문. PDF·IMAGE는 NULL',
  extracted_text     LONGTEXT      NULL     COMMENT '추출한 본문 텍스트. 1단계는 HTML·텍스트 PDF(pypdf), 이미지·스캔 PDF는 2단계(Vision/OCR)',
  file_path          VARCHAR(500)  NULL     COMMENT 'PDF·IMAGE 파일의 저장 경로. 바이너리는 DB가 아닌 서버 디스크에 둔다. 보관 위치는 인프라 담당과 협의 (논의 필요)',
  extract_status     VARCHAR(20)   NOT NULL COMMENT '추출 상태. EXTRACTED | PENDING(2단계 해석 대기) | FAILED | UNSUPPORTED. 읽지 못한 문서를 정상 공고로 처리하지 않는다 (WF-SRC-03)',
  created_at         DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at         DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_document_run_item FOREIGN KEY (crawl_run_item_id) REFERENCES crawl_run_item (id),
  CONSTRAINT fk_document_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='수집한 공고 원문(웹 문서·PDF·이미지). 공개 공고만 저장하며 사용자가 가져온 개인 문서는 저장하지 않는다 (명세서 3.3)';

CREATE TABLE job_posting_version (
  id              BIGINT    NOT NULL AUTO_INCREMENT COMMENT '공고 버전 기록 ID',
  job_posting_id  BIGINT    NOT NULL COMMENT '공고 ID',
  version         INT       NOT NULL COMMENT '공고 버전. job_posting.version과 같은 번호 체계',
  changed_fields  JSON      NOT NULL COMMENT '이전 버전 대비 바뀐 항목 이름 목록. 예: ["end_at", "positions[0].questions"]. 최초 버전은 빈 배열',
  snapshot        JSON      NOT NULL COMMENT '이 버전 시점의 공고 전체(직무·문항 포함, 각 ID 포함). 개인 자소서가 작성 당시 문항을 다시 보여줄 때 사용한다',
  crawl_run_id    BIGINT    NULL     COMMENT '이 버전을 만든 수집 실행 ID. 운영자 보정으로 생긴 버전은 NULL',
  created_at      DATETIME  NOT NULL COMMENT '버전 생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_posting_version (job_posting_id, version),
  CONSTRAINT fk_version_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_version_crawl_run FOREIGN KEY (crawl_run_id) REFERENCES crawl_run (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고 변경 기록 (WF-SRC-07). 변경이 생길 때마다 전체 스냅샷을 남긴다.
공고가 바뀌어도 기존 개인 자소서 질문·답변을 자동으로 덮어쓰지 않으며, 자소서는 사용한 공고 버전을 기록한다.';

CREATE TABLE job_posting_field_evidence (
  id                 BIGINT       NOT NULL AUTO_INCREMENT COMMENT '추출 근거 ID',
  job_posting_id     BIGINT       NOT NULL COMMENT '공고 ID',
  version            INT          NOT NULL COMMENT '근거가 해당하는 공고 버전',
  field_name         VARCHAR(100) NOT NULL COMMENT '근거 대상 항목. 예: end_at, positions[0].name, positions[0].questions[1]',
  evidence_text      TEXT         NULL     COMMENT '원문의 근거 문구',
  source_location    VARCHAR(255) NULL     COMMENT '원문 안의 위치. 예: CSS 선택자, PDF 페이지 번호',
  crawl_document_id  BIGINT       NULL     COMMENT '근거가 있는 원문 문서 ID',
  extraction_method  VARCHAR(10)  NOT NULL COMMENT '추출 방식. RULE(규칙, 1단계) | AI(모델 해석, 2단계). AI 추론값과 원문 명시값을 구분한다 (명세서 4장)',
  created_at         DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_evidence_field (job_posting_id, version, field_name),
  CONSTRAINT fk_evidence_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_evidence_document FOREIGN KEY (crawl_document_id) REFERENCES crawl_document (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고 항목별 추출 근거. 상세 화면에서 값이 원문 어디에서 왔는지 보여준다 (WF-JOB-04).
새 버전이 생기면 그 버전의 근거를 새로 기록하고 이전 버전 근거는 남겨 둔다.';

CREATE TABLE job_posting_correction (
  id              BIGINT       NOT NULL AUTO_INCREMENT COMMENT '보정 ID',
  job_posting_id  BIGINT       NOT NULL COMMENT '공고 ID',
  field_name      VARCHAR(100) NOT NULL COMMENT '보정한 항목. job_posting_field_evidence.field_name과 같은 표기',
  before_value    TEXT         NULL     COMMENT '보정 전 값',
  after_value     TEXT         NULL     COMMENT '보정 후 값',
  reason          VARCHAR(500) NOT NULL COMMENT '보정 사유와 근거',
  corrected_by    BIGINT       NOT NULL COMMENT '보정한 운영자 회원 ID (role = ADMIN)',
  active          BOOLEAN      NOT NULL COMMENT '보정 유지 여부.
TRUE: 수집기가 이 항목을 덮어쓰지 않는다. 원문 값이 바뀌었으면 공고를 NEEDS_REVIEW로 둔다.
FALSE: 운영자가 보정을 해제한 상태. 다음 수집부터 원문 값을 다시 자동 반영한다',
  created_at      DATETIME     NOT NULL COMMENT '보정 시각 (UTC)',
  updated_at      DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_correction_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_correction_member FOREIGN KEY (corrected_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='운영자 보정 이력 (WF-SRC-10). 수집 오류·예외 데이터만 보정하며, 정상 공고를 수작업으로 등록하는 용도가 아니다.
다음 자동 수집이 보정값을 조용히 덮어쓰지 않게 active로 통제한다.';

ALTER TABLE job_posting
  ADD CONSTRAINT fk_job_posting_crawl_source FOREIGN KEY (crawl_source_id) REFERENCES crawl_source (id);


-- =====================================================================
-- ③ 문의
-- =====================================================================

CREATE TABLE inquiry (
  id                 BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 ID',
  inquiry_no         VARCHAR(20)  NOT NULL COMMENT '접수번호. INQ-YYYYMMDD-NNNN 형식. 접수 결과로 사용자에게 보여준다 (WF-SUP-03)',
  member_id          BIGINT       NOT NULL COMMENT '문의한 회원 ID. 회원만 문의할 수 있다. 로그인할 수 없는 사람의 문의 경로는 TD-03 결정 전까지 보류',
  client_request_id  CHAR(36)     NOT NULL COMMENT '웹이 문의 창을 열 때 만든 요청 ID(UUID). 같은 요청을 다시 보내면 새로 접수하지 않고 처음 접수번호를 돌려준다 (WF-SUP-03)',
  inquiry_type       VARCHAR(30)  NOT NULL COMMENT '문의 유형. SERVICE(서비스 이용) | COVER_LETTER(자기소개서 작성·관리) | AUTO_APPLY(지원서 자동 입력) | JOB_POSTING(채용공고) | ACCOUNT(계정·로그인) | BUG_REPORT(오류 신고) | OTHER(기타)',
  content_enc        MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '문의 내용 암호문. 중앙 개인 자료가 자동으로 첨부되지 않는다 (ADR-0161)',
  reply_email_enc    VARCHAR(1500) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '답변 등록 안내를 받을 이메일 암호문 (선택). 안내 메일에는 답변 본문을 넣지 않는다 (ADR-0159)',
  posting_id         VARCHAR(191) COLLATE utf8mb4_bin NULL COMMENT '공고 오류 신고일 때 공개 공고 API의 문자열 ID (WF-JOB-09). 중앙 공고 표가 없어 FK를 두지 않는다 (ADR-0072). 그 외에는 NULL',
  posting_url        VARCHAR(2048) NULL    COMMENT '공고 오류 신고일 때 신고한 공고 상세 주소. 그 외에는 NULL',
  status             VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | IN_PROGRESS(처리 중) | ANSWERED(답변 완료) | CLOSED(종료). 관리자 답변 → ANSWERED, 사용자 추가 질문 → RECEIVED, 관리자 사유 종료 또는 답변 후 7일 무응답 자동 종료 → CLOSED. CLOSED에는 더 쓸 수 없다 (WF-ADM-09, ADR-0073)',
  answered_at        DATETIME     NULL     COMMENT '첫 관리자 답변 시각 (UTC). 답변 본문은 inquiry_message에 둔다',
  last_answered_at   DATETIME     NULL     COMMENT '마지막 관리자 답변 시각 (UTC). 7일 무응답 자동 종료의 기준',
  closed_at          DATETIME     NULL     COMMENT '종료(CLOSED) 처리 시각 (UTC). 보관 기간 계산의 기준',
  closed_reason      VARCHAR(500) NULL     COMMENT '종료 사유. 관리자가 적은 사유 또는 "자동 종료"',
  privacy_agreed_at  DATETIME     NOT NULL COMMENT '문의용 개인정보 수집·이용 동의 시각 (UTC). 동의 없이 접수하지 않는다 (WF-SUP-04)',
  created_at         DATETIME     NOT NULL COMMENT '접수 시각 (UTC)',
  updated_at         DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_no (inquiry_no),
  UNIQUE KEY uk_inquiry_request (member_id, client_request_id),
  KEY idx_inquiry_closed (closed_at),
  KEY idx_inquiry_status (status, last_answered_at),
  CONSTRAINT fk_inquiry_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT ck_inquiry_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)),
  CONSTRAINT ck_inquiry_reply_email_encrypted CHECK (reply_email_enc IS NULL OR reply_email_enc LIKE 'v1:%'),
  CONSTRAINT ck_inquiry_content_encrypted CHECK (content_enc LIKE 'v1:%')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 문의 (WF-SUP-02~04). 첫 질문은 content, 이후 대화는 inquiry_message에 둔다 (ADR-0073).
보관: 종료(closed_at) 후 30일이 지나면 배치로 대화·첨부와 행을 실제 삭제한다. deleted_at은 두지 않는다.
보관 기간은 기술 기본값이며 외부 공개 전 TD-03에서 확정한다 (확인 필요). 화면 안내문은 30일로 맞춘다.';

CREATE TABLE inquiry_message (
  id                 BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 대화 글 ID',
  inquiry_id         BIGINT       NOT NULL COMMENT '문의 ID',
  author_type        VARCHAR(10)  NOT NULL COMMENT '작성자 종류. USER(문의한 회원의 추가 질문) | ADMIN(관리자 답변)',
  author_member_id   BIGINT       NOT NULL COMMENT '작성한 회원 ID. USER면 문의한 회원, ADMIN이면 답변한 관리자',
  body_enc           MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '글 내용 암호문. 원문 1~5,000자 (ADR-0161)',
  client_request_id  CHAR(36)     NOT NULL COMMENT '화면이 글 입력란을 열 때 만든 요청 ID(UUID). 같은 요청을 다시 보내면 새로 저장하지 않는다',
  created_at         DATETIME     NOT NULL COMMENT '작성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_message_request (inquiry_id, client_request_id),
  KEY idx_inquiry_message_order (inquiry_id, created_at),
  CONSTRAINT fk_message_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id),
  CONSTRAINT fk_message_author FOREIGN KEY (author_member_id) REFERENCES app_member (id),
  CONSTRAINT ck_message_author_type CHECK (author_type IN ('USER', 'ADMIN')),
  CONSTRAINT ck_inquiry_message_body_encrypted CHECK (body_enc LIKE 'v1:%')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 대화 (ADR-0073). 첫 질문 뒤의 추가 질문·관리자 답변을 시간순으로 쌓는다. 수정·삭제하지 않고 문의와 함께 삭제한다';

CREATE TABLE inquiry_attachment (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 첨부 ID',
  inquiry_id     BIGINT       NOT NULL COMMENT '문의 ID',
  message_id     BIGINT       NULL     COMMENT '첨부가 달린 대화 글 ID. NULL이면 첫 문의의 첨부 (ADR-0073)',
  content_enc    MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '이미지 파일 내용 암호문. 원본 크기의 약 1.33배. 중앙 DB에 저장해 ADR-0018 DB 교체·백업과 함께 움직인다 (ADR-0072, ADR-0161). 문의 삭제 시 함께 삭제',
  original_name  VARCHAR(255) NOT NULL COMMENT '사용자가 올린 파일 이름',
  content_type   VARCHAR(50)  NOT NULL COMMENT '파일 MIME 형식. 이미지만 허용 (예: image/png, image/jpeg). 영상은 받지 않는다',
  size_bytes     INT          NOT NULL COMMENT '파일 크기(바이트). 2MiB(2,097,152) 이하',
  created_at     DATETIME     NOT NULL COMMENT '업로드 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_attachment_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id),
  CONSTRAINT fk_attachment_message FOREIGN KEY (message_id) REFERENCES inquiry_message (id),
  CONSTRAINT ck_inquiry_attachment_content_encrypted CHECK (content_enc LIKE 'v1:%')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 첨부 이미지. 글(첫 문의·추가 질문·관리자 답변)당 최대 3개, 각 2MiB 이하, 문의당 10개까지 (ADR-0073). 사용자가 직접 선택한 파일만 받는다 (WF-SUP-04).
화면 안내도 이 기준(글당 3개, 각 2MB)으로 표시한다.';


-- =====================================================================
-- ③ AI 이용 한도·멤버십 (ADR-0149)
-- =====================================================================

CREATE TABLE ai_usage (
  id             BIGINT      NOT NULL AUTO_INCREMENT COMMENT 'AI 이용량 ID',
  member_id      BIGINT      NOT NULL COMMENT '회원 ID',
  usage_date     DATE        NOT NULL COMMENT '집계 날짜. 한국 시간(KST) 자정 기준으로 나눈다. 시각은 UTC로 저장하지만 한도는 KST 날짜로 초기화된다',
  task_type      VARCHAR(30) NOT NULL COMMENT 'AI 작업 종류. JOB_ANALYSIS(공고 분석) | DRAFT(초안 생성) | REVISION(첨삭) | EXPERIENCE_MATCH(경험 매칭) | FORM_MAPPING(양식 매핑). 등급별 하루 한도는 현재 DRAFT·REVISION에만 적용한다 (ADR-0149)',
  request_count  INT         NOT NULL DEFAULT 0 COMMENT '해당 날짜·작업의 요청 수. 요청을 받을 때 1 증가시키고 한도와 비교한다',
  created_at     DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at     DATETIME    NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_ai_usage (member_id, usage_date, task_type),
  CONSTRAINT fk_ai_usage_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원별 AI 요청 한도 확인용 일별 집계 (WF-APP-03, WF-AI-09, WF-MEM-01).
요청 본문·결과는 저장하지 않는다 (WF-NFR-02). 요청별 기록은 운영 로그(본문 제외)로 남긴다.
한도 값은 테이블이 아닌 서버 설정으로 등급(FREE·PLUS)별로 관리한다. 초기값은 ADR-0149를 따른다.
API는 AI 서비스 호출 전에 오늘 행의 request_count를 원자적으로 1 올리며 한도와 비교하고, 넘으면 AI 서비스를 호출하지 않는다.
탈퇴 시 계정과 함께 삭제한다.';

CREATE TABLE membership_order (
  id               CHAR(36)     CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '주문 ID (UUID). 토스페이먼츠 orderId로 그대로 보낸다',
  member_id        BIGINT       NOT NULL COMMENT '주문한 회원 ID. 승인·환불 때 세션 회원과 대조한다',
  plan             VARCHAR(20)  NOT NULL COMMENT '상품 등급. PLUS',
  period_days      SMALLINT     NOT NULL COMMENT '이용 기간(일). 주문 생성 시 서버 설정 값으로 고정한다',
  order_name       VARCHAR(100) NOT NULL COMMENT '결제창에 보이는 상품명. 예: Jobis PLUS 30일 이용권',
  amount           INT          NOT NULL COMMENT '결제 금액(원). 주문 생성 시 서버가 정하며 승인 요청 금액과 대조한다',
  test_payment     BOOLEAN      NOT NULL COMMENT '테스트 키로 만든 주문인지. 결제 내역에 테스트 결제 표시를 위해 남긴다. 현재는 항상 TRUE',
  status           VARCHAR(20)  NOT NULL COMMENT 'READY(결제 대기) | PAID(승인 완료) | FAILED(결제 실패·취소) | CANCELED(환불). READY에서만 PAID·FAILED로, PAID에서만 CANCELED로 바꾼다',
  payment_key      VARCHAR(200) NULL     COMMENT '토스페이먼츠 결제 키. 승인 요청 때 받는다',
  method           VARCHAR(30)  NULL     COMMENT '결제 수단(토스 응답의 method). 예: 카드, 간편결제',
  failure_code     VARCHAR(100) NULL     COMMENT '실패 코드 (토스 실패 이동 주소 또는 승인 오류)',
  failure_message  VARCHAR(500) NULL     COMMENT '실패 사유',
  approved_at      DATETIME(6)  NULL     COMMENT '승인 시각 (UTC)',
  canceled_at      DATETIME(6)  NULL     COMMENT '환불(결제 취소) 시각 (UTC)',
  cancel_reason    VARCHAR(200) NULL     COMMENT '환불 사유. 토스 취소 API에 보낸 값',
  created_at       DATETIME(6)  NOT NULL COMMENT '주문 생성 시각 (UTC)',
  updated_at       DATETIME(6)  NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_membership_order_payment_key (payment_key),
  KEY idx_membership_order_member (member_id, created_at),
  CONSTRAINT ck_membership_order_plan CHECK (plan IN ('PLUS')),
  CONSTRAINT ck_membership_order_amount CHECK (amount > 0 AND period_days > 0),
  CONSTRAINT ck_membership_order_status CHECK (status IN ('READY', 'PAID', 'FAILED', 'CANCELED')),
  CONSTRAINT ck_membership_order_paid CHECK (status NOT IN ('PAID', 'CANCELED') OR (payment_key IS NOT NULL AND approved_at IS NOT NULL)),
  CONSTRAINT ck_membership_order_canceled CHECK ((status = 'CANCELED') = (canceled_at IS NOT NULL)),
  CONSTRAINT fk_membership_order_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='멤버십 이용권 주문·결제 원장 (WF-MEM-02~04, ADR-0149). 토스페이먼츠 테스트 키로만 결제하며 실제 청구는 없다.
상태 조건부 갱신(WHERE status = READY)으로 같은 주문의 중복 승인을 막는다. 카드 번호 등 결제 수단 상세는 저장하지 않는다.
탈퇴해도 운영 기록으로 보존한다(문의·제재 이력과 같음). 운영 DB는 master 배포마다 개발 스냅샷으로 교체되어 운영에서 만든 주문은 사라진다(ADR-0018).';

CREATE TABLE member_membership (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '이용 기간 ID',
  member_id         BIGINT       NOT NULL COMMENT '회원 ID',
  plan              VARCHAR(20)  NOT NULL COMMENT '등급. PLUS. FREE는 행을 두지 않는다',
  source            VARCHAR(20)  NOT NULL COMMENT '부여 경로. PAYMENT(이용권 결제) | ADMIN(관리자 부여). 부여·회수한 관리자는 admin_audit_log에 남긴다',
  order_id          CHAR(36)     CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT 'PAYMENT일 때 결제 주문 ID',
  starts_at         DATETIME(6)  NOT NULL COMMENT '시작 시각 (UTC). 이미 PLUS면 현재 만료 시각부터 이어 붙인다',
  ends_at           DATETIME(6)  NOT NULL COMMENT '만료 시각 (UTC). 지나면 별도 작업 없이 FREE로 계산한다',
  ai_request_count  INT          NOT NULL DEFAULT 0 COMMENT '이 기간이 적용된 동안 받은 AI 요청 수. 환불 가능 여부(0회) 판단에 쓴다',
  revoked_at        DATETIME(6)  NULL     COMMENT '회수 시각 (UTC). 환불 또는 관리자 회수',
  revoke_reason     VARCHAR(30)  NULL     COMMENT '회수 사유. REFUND | ADMIN_REVOKE',
  created_at        DATETIME(6)  NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_membership_order (order_id),
  KEY idx_member_membership_period (member_id, ends_at),
  CONSTRAINT ck_member_membership_plan CHECK (plan IN ('PLUS')),
  CONSTRAINT ck_member_membership_source CHECK (source IN ('PAYMENT', 'ADMIN')),
  CONSTRAINT ck_member_membership_order CHECK ((source = 'PAYMENT') = (order_id IS NOT NULL)),
  CONSTRAINT ck_member_membership_period CHECK (ends_at > starts_at),
  CONSTRAINT ck_member_membership_revoke CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL) AND (revoke_reason IS NULL OR revoke_reason IN ('REFUND', 'ADMIN_REVOKE'))),
  CONSTRAINT fk_member_membership_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_member_membership_order FOREIGN KEY (order_id) REFERENCES membership_order (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='멤버십 이용 기간 (WF-MEM-01·04, WF-ADM-12, ADR-0149). 지금 시각이 starts_at~ends_at 안이고 회수되지 않은 행이 있으면 PLUS다.
결제한 기간은 환불로만, 관리자 부여 기간은 관리자 회수로만 회수한다. 탈퇴 시 계정과 함께 삭제한다.';


-- =====================================================================
-- ④ 후속: 커뮤니티
-- 명세서 범위: 후속 (WF-CMT). 첫 출시 완료 조건에는 포함되지 않는다
-- =====================================================================

CREATE TABLE community_topic (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '주제 ID',
  name             VARCHAR(30)  NOT NULL COMMENT '표시 이름. 처음 만든 회원이 입력한 이름(공백 정리 후)',
  normalized_name  VARCHAR(30)  NOT NULL COMMENT '같은 주제 판단용 이름. 공백을 빼고 소문자로 바꾼 값',
  created_by       BIGINT       NOT NULL COMMENT '처음 만든 회원 ID. 도배 대응용',
  created_at       DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_topic_normalized (normalized_name),
  CONSTRAINT fk_topic_creator FOREIGN KEY (created_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 주제 (WF-CMT-07). 기업·직무·면접 등 자유 주제. 이름은 공백 정리 후 1~30자, 글자·숫자·공백과 · & - + . 만 허용한다.
공백을 뺀 소문자 이름이 같으면 같은 주제로 보고 처음 만든 이름을 표시한다. 글 수는 저장하지 않고 조회할 때 보이는 글만 센다.';

CREATE TABLE community_post (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '게시글 ID',
  member_id      BIGINT       NOT NULL COMMENT '작성 회원 ID',
  topic_id       BIGINT       NULL     COMMENT '주제 ID (WF-CMT-07). 글당 0~1개이며 없으면 NULL',
  post_type      VARCHAR(20)  NOT NULL COMMENT '글 종류. NORMAL(일반) | POLL(투표)',
  title          VARCHAR(100) NOT NULL COMMENT '제목',
  body           TEXT         NOT NULL COMMENT '본문',
  view_count     INT          NOT NULL DEFAULT 0 COMMENT '조회 수. 작성자가 아닌 회원의 KST 날짜별 첫 조회(community_post_view 등록)에만 +1',
  like_count     INT          NOT NULL DEFAULT 0 COMMENT '좋아요 수. community_post_like 등록·취소 시 애플리케이션이 같은 트랜잭션에서 원자적으로 갱신한다. 인기순 정렬 기준',
  comment_count  INT          NOT NULL DEFAULT 0 COMMENT '보이는 댓글 수. 댓글 등록 시 +1, 관리자가 댓글을 숨기면 -1, 복구하면 +1을 같은 트랜잭션에서 원자적으로 갱신한다. 댓글순 정렬·인기글 점수 기준',
  created_at     DATETIME     NOT NULL COMMENT '작성 시각 (UTC)',
  updated_at     DATETIME     NOT NULL COMMENT '수정 시각 (UTC). 사용자 수정 기능은 없고 집계 수 갱신 시 바뀐다',
  deleted_at     DATETIME     NULL     COMMENT '관리자 숨김 시각 (UTC). 관리자 신고 처리(WF-ADM-13)·이용 정지로만 숨긴다. 숨긴 글은 목록·상세에서 제외한다. 복구하면 NULL',
  author_deleted_at DATETIME  NULL     COMMENT '작성자 삭제 시각 (UTC). 본인 글 삭제(숨김)로 기록하며 행은 지우지 않고 목록·상세에서 제외한다. 관리자 복구와 무관하게 유지되고 되돌리지 않는다',
  PRIMARY KEY (id),
  KEY idx_post_latest (deleted_at, created_at),
  KEY idx_post_like (deleted_at, like_count),
  KEY idx_post_view (deleted_at, view_count),
  KEY idx_post_comment (deleted_at, comment_count),
  KEY idx_post_member (member_id, created_at),
  KEY idx_post_topic (topic_id, created_at),
  CONSTRAINT fk_post_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_post_topic FOREIGN KEY (topic_id) REFERENCES community_topic (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 게시글 (WF-CMT-01·02). 작성자는 회원이다.
수 컬럼은 목록 정렬용 집계값이다. 정렬은 인기순(like_count)·조회순·댓글순·최신순이며, 같은 값이면 최신 글이 앞선다.
글 수정은 없고 작성자는 본인 글을 삭제(숨김)할 수 있다(author_deleted_at). 보이는 글은 deleted_at과 author_deleted_at이 모두 NULL인 글이다.
화면에는 작성자의 닉네임(가명)만 표시한다.';

CREATE TABLE community_comment (
  id          BIGINT    NOT NULL AUTO_INCREMENT COMMENT '댓글 ID',
  post_id     BIGINT    NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT    NOT NULL COMMENT '작성 회원 ID',
  body        TEXT      NOT NULL COMMENT '댓글 내용',
  created_at  DATETIME  NOT NULL COMMENT '작성 시각 (UTC)',
  updated_at  DATETIME  NOT NULL COMMENT '수정 시각 (UTC). 사용자 수정 기능은 없다',
  deleted_at  DATETIME  NULL     COMMENT '숨김 시각 (UTC). 사용자 삭제 기능은 없고 관리자 신고 처리(WF-ADM-13)로만 숨긴다. 숨기거나 복구하면 글의 comment_count도 함께 바꾼다',
  PRIMARY KEY (id),
  KEY idx_comment_post (post_id, created_at),
  CONSTRAINT fk_comment_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_comment_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글 댓글 (WF-CMT-02). 작성만 가능하고 수정·삭제는 제공하지 않는다. 대댓글은 두지 않는다';

CREATE TABLE community_post_like (
  post_id     BIGINT    NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT    NOT NULL COMMENT '좋아요한 회원 ID',
  created_at  DATETIME  NOT NULL COMMENT '좋아요 시각 (UTC)',
  PRIMARY KEY (post_id, member_id),
  CONSTRAINT fk_like_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_like_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글 좋아요. 한 회원은 한 글에 한 번만 누를 수 있다. 취소하면 행을 삭제한다';

CREATE TABLE community_post_view (
  post_id     BIGINT      NOT NULL COMMENT '게시글 ID',
  member_id   BIGINT      NOT NULL COMMENT '조회한 회원 ID',
  view_date   DATE        NOT NULL COMMENT '조회한 날짜 (KST)',
  created_at  DATETIME    NOT NULL COMMENT '그날 첫 조회 시각 (UTC)',
  PRIMARY KEY (post_id, member_id, view_date),
  KEY idx_post_view_date (view_date),
  KEY idx_post_view_member (member_id),
  CONSTRAINT fk_post_view_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_post_view_member FOREIGN KEY (member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='글 조회 기록. 회원·글·KST 날짜당 1행이며 그날 첫 조회에만 조회 수를 올린다. 작성자 본인 조회는 기록하지 않는다.
보관 기간(기본 7일)이 지나면 정리 작업이 지우고, 탈퇴하면 회원의 기록을 삭제한다';

CREATE TABLE community_poll_option (
  id          BIGINT       NOT NULL AUTO_INCREMENT COMMENT '투표 선택지 ID',
  post_id     BIGINT       NOT NULL COMMENT '투표 게시글 ID (post_type = POLL)',
  sort_order  SMALLINT     NOT NULL COMMENT '선택지 순서',
  label       VARCHAR(100) NOT NULL COMMENT '선택지 문구',
  created_at  DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_poll_option_order (post_id, sort_order),
  CONSTRAINT fk_poll_option_post FOREIGN KEY (post_id) REFERENCES community_post (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='투표 글의 선택지 (WF-CMT-04). 글당 2~5개, 같은 글 안에서 문구 중복 불가(애플리케이션 검증).
선택지별 득표 수는 community_poll_vote에서 센다';

CREATE TABLE community_poll_vote (
  post_id         BIGINT    NOT NULL COMMENT '투표 게시글 ID',
  member_id       BIGINT    NOT NULL COMMENT '투표한 회원 ID',
  poll_option_id  BIGINT    NOT NULL COMMENT '고른 선택지 ID. 같은 post_id의 선택지여야 한다 (애플리케이션에서 검증)',
  created_at      DATETIME  NOT NULL COMMENT '투표 시각 (UTC)',
  PRIMARY KEY (post_id, member_id),
  CONSTRAINT fk_vote_post FOREIGN KEY (post_id) REFERENCES community_post (id),
  CONSTRAINT fk_vote_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_vote_option FOREIGN KEY (poll_option_id) REFERENCES community_poll_option (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='투표 기록 (WF-CMT-04). 1인 1표(단일 선택)이며 PK로 중복 투표를 막는다. 투표 후 변경·취소는 없다';

CREATE TABLE community_member_block (
  blocker_id  BIGINT    NOT NULL COMMENT '차단한 회원 ID',
  blocked_id  BIGINT    NOT NULL COMMENT '차단된 회원 ID',
  created_at  DATETIME  NOT NULL COMMENT '차단 시각 (UTC)',
  PRIMARY KEY (blocker_id, blocked_id),
  KEY idx_block_blocked (blocked_id),
  CONSTRAINT fk_block_blocker FOREIGN KEY (blocker_id) REFERENCES app_member (id),
  CONSTRAINT fk_block_blocked FOREIGN KEY (blocked_id) REFERENCES app_member (id),
  CONSTRAINT ck_block_not_self CHECK (blocker_id <> blocked_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='커뮤니티 사용자 차단 (WF-CMT-05). 단방향이며 차단한 회원에게만 상대의 글·댓글을 숨긴다. 해제하면 행을 삭제한다';


CREATE TABLE content_report (
  id           BIGINT       NOT NULL AUTO_INCREMENT COMMENT '신고 ID',
  target_type  VARCHAR(20)  NOT NULL COMMENT '신고 대상 종류. POST | COMMENT | MEMBER',
  target_id    BIGINT       NOT NULL COMMENT '신고 대상 ID. target_type에 따라 community_post·community_comment·app_member의 ID. 대상이 여러 테이블이라 FK를 걸지 않는다',
  reporter_id  BIGINT       NOT NULL COMMENT '신고한 회원 ID',
  reason       VARCHAR(500) NOT NULL COMMENT '신고 사유',
  status       VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | RESOLVED(조치 완료) | REJECTED(조치 없음). 같은 대상(target_type, target_id)의 RECEIVED 신고를 묶어 한 번에 처리한다',
  handled_by   BIGINT       NULL     COMMENT '처리한 운영자 회원 ID (role = ADMIN)',
  handled_at   DATETIME     NULL     COMMENT '처리 시각 (UTC)',
  created_at   DATETIME     NOT NULL COMMENT '신고 시각 (UTC)',
  updated_at   DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_report_once (target_type, target_id, reporter_id),
  KEY idx_report_status (status, created_at),
  CONSTRAINT fk_report_reporter FOREIGN KEY (reporter_id) REFERENCES app_member (id),
  CONSTRAINT fk_report_handler FOREIGN KEY (handled_by) REFERENCES app_member (id),
  CONSTRAINT ck_report_target CHECK (target_type IN ('POST', 'COMMENT', 'MEMBER')),
  CONSTRAINT ck_report_status CHECK (status IN ('RECEIVED', 'RESOLVED', 'REJECTED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='게시글·댓글·사용자 신고 (WF-CMT-05, WF-ADM-13). 같은 회원이 같은 대상을 두 번 신고할 수 없다. 관리자 신고 관리에서 조회한다';

-- =====================================================================
-- ④ 후속: 기업 통계·전공별 추천
-- 명세서 범위: 후속 (WF-COMP-02, WF-REC). 데이터 출처는 (논의 필요)
-- =====================================================================

CREATE TABLE company_stat (
  id           BIGINT       NOT NULL AUTO_INCREMENT COMMENT '기업 통계 ID',
  company_id   BIGINT       NOT NULL COMMENT '기업 ID',
  position_id  BIGINT       NULL     COMMENT '직무 단위 통계면 모집 직무 ID. 기업 전체 통계면 NULL. 예: 지원자 분석은 직무별로 보여준다',
  stat_type    VARCHAR(50)  NOT NULL COMMENT '통계 종류. 예: AVERAGE_SALARY, EMPLOYEE_COUNT, APPLICANT_COUNT. 허용 값은 데이터 출처 확정 후 정한다 (논의 필요)',
  value        VARCHAR(255) NOT NULL COMMENT '통계 값. 숫자도 문자열로 저장하고 stat_type에 따라 해석한다',
  source_name  VARCHAR(100) NOT NULL COMMENT '출처 이름. 출처가 없는 값은 저장하지 않는다 (WF-COMP-02)',
  source_url   VARCHAR(1000) NULL    COMMENT '출처 주소',
  sample_size  INT          NULL     COMMENT '표본 수. 표본 기반 통계면 필수로 채운다',
  as_of_date   DATE         NOT NULL COMMENT '기준 시점',
  created_at   DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at   DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_stat_company FOREIGN KEY (company_id) REFERENCES company (id),
  CONSTRAINT fk_stat_position FOREIGN KEY (position_id) REFERENCES job_posting_position (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='기업 통계 (WF-COMP-02). 출처·표본·기준 시점이 있는 값만 저장한다.
개인 지원 이력에서 통계를 자동 생성하지 않는다. 별도 통계 제안은 실행 DDL에서 제외한다.
그 외 통계의 출처는 (논의 필요).';

CREATE TABLE major_job_category_map (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '전공-직무 연결 ID',
  major_name       VARCHAR(100) NOT NULL COMMENT '전공명',
  job_category_id  BIGINT       NOT NULL COMMENT '추천할 직무 분류 ID',
  created_at       DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at       DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_major_job_category (major_name, job_category_id),
  CONSTRAINT fk_major_map_job_category FOREIGN KEY (job_category_id) REFERENCES job_category (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='전공별 기업·직무 추천의 조건 필터 (WF-REC-02). 입력한 전공에 연결된 직무의 공고를 보여준다.
학교·전공별 지원 통계 기반 추천이 아니므로 그렇게 표현하지 않으며, AI 추천으로 표시하지 않는다. 연결 데이터의 출처는 (논의 필요).';


-- =====================================================================
-- 공지사항 (WF-ADM-10, 필수)
-- 게시·내림 이력은 admin_audit_log(NOTICE_PUBLISH·NOTICE_UNPUBLISH)에 남긴다
-- 삭제는 deleted_at만 기록하고 10일 뒤 정리 작업이 실제로 지운다. 게시 중인 공지는 수정·삭제할 수 없다
-- =====================================================================

CREATE TABLE notice (
  id            BIGINT        NOT NULL AUTO_INCREMENT COMMENT '공지사항 ID',
  title         VARCHAR(200)  NOT NULL COMMENT '제목',
  body          MEDIUMTEXT    NOT NULL COMMENT '본문',
  pinned        BOOLEAN       NOT NULL COMMENT '목록 상단 고정 여부',
  published_at  DATETIME      NULL     COMMENT '게시 시각 (UTC). NULL이면 작성 중(비공개). 현재 시각 이후면 예약 게시',
  created_by    BIGINT        NOT NULL COMMENT '작성한 운영자 회원 ID (role = ADMIN)',
  created_at    DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at    DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at    DATETIME      NULL     COMMENT '삭제 시각 (UTC). NULL이 아니면 삭제 대기로 목록·조회에서 빠지고 보관 기간 뒤 실제 삭제',
  PRIMARY KEY (id),
  KEY idx_notice_deleted (deleted_at),
  CONSTRAINT fk_notice_creator FOREIGN KEY (created_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 공지사항. 운영자만 작성한다. 내리면 published_at을 NULL로 바꾸고, 삭제하면 deleted_at을 기록한다';


-- =====================================================================
-- ⑥ 자동 지원 운영
-- ADR-0010·0011. 회원 소유가 아닌 운영 데이터. 실행 원장(execution-schema.sql)이 참조한다
-- =====================================================================

CREATE TABLE apply_site (
  site_key              VARCHAR(253) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
                        COMMENT '지원 사이트 식별자. 지원 URL의 등록 도메인을 소문자로 저장 (예: saramin.co.kr). 하위 도메인이 달라도 같은 로그인이면 같은 사이트',
  display_name          VARCHAR(100) NOT NULL COMMENT '화면 표시 이름',
  auto_apply_supported  BOOLEAN      NOT NULL DEFAULT FALSE COMMENT '자동 지원 지원 여부. FALSE면 실행 전에 미지원 사이트로 안내한다 (WF-AUTO-04)',
  draft_save_supported  BOOLEAN      NULL     COMMENT '사이트 임시 저장 기능 여부. NULL이면 미확인 (WF-AUTO-08)',
  verified_at           DATETIME     NULL     COMMENT '지원 여부를 마지막으로 검증한 시각 (UTC). 실제 값은 V-01 검증 후 채운다',
  created_at            DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at            DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (site_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='자동 지원 대상 사이트 목록. 사이트 세션·차단 기록이 이 식별자로 묶인다';

CREATE TABLE runner_instance (
  id                 VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
                     COMMENT 'runner 프로세스 식별자. application_run.lease_owner 값',
  host               VARCHAR(255) NOT NULL COMMENT '실행 중인 서버 호스트 이름',
  max_concurrency    SMALLINT     NOT NULL COMMENT '이 runner가 동시에 실행할 수 있는 작업 수. 서버 전체 한도는 ONLINE runner의 합과 서버 설정 중 작은 값',
  status             VARCHAR(20)  NOT NULL COMMENT '상태. ONLINE(작업 수락) | DRAINING(새 작업 수락 중지, 진행 중 작업만 처리) | OFFLINE',
  last_heartbeat_at  DATETIME     NULL     COMMENT '마지막 생존 신호 시각 (UTC). 끊기면 이 runner의 실행권은 만료 후 확인 필요로 넘어간다',
  started_at         DATETIME     NOT NULL COMMENT '프로세스 시작 시각 (UTC). 재시작하면 새 행 또는 갱신된 시작 시각으로 구분한다',
  created_at         DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at         DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT ck_runner_concurrency CHECK (max_concurrency > 0),
  CONSTRAINT ck_runner_status CHECK (status IN ('ONLINE', 'DRAINING', 'OFFLINE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='자동 지원 실행기(runner) 인스턴스. 대기열 배정·서버 전체 한도·관리자 실행 모니터링(WF-ADM-11)에 사용한다. runner는 DB 자격증명이 없으며 API를 통해 갱신한다';


-- =====================================================================
-- ⑦ 관리자 (WF-ADM-01·10)
-- 관리자도 개인 이력·자소서 본문·첨부, 채용 사이트 세션, 원격 화면 내용을 볼 수 없다
-- =====================================================================

CREATE TABLE admin_audit_log (
  id               BIGINT       NOT NULL AUTO_INCREMENT COMMENT '감사 로그 ID',
  actor_member_id  BIGINT       NOT NULL COMMENT '행위를 한 관리자 회원 ID',
  action           VARCHAR(40)  NOT NULL COMMENT '행위. 예: ROLE_REVOKE, MEMBER_SUSPEND, MEMBER_UNSUSPEND, POSTING_CORRECT, POSTING_MANUAL_CREATE, POSTING_HIDE, POSTING_UNPUBLISH, POSTING_DELETE, COMPANY_MERGE, COMPANY_CORRECT, CRAWL_SOURCE_UPDATE, CRAWL_RERUN, INQUIRY_ANSWER, INQUIRY_STATUS, NOTICE_PUBLISH, NOTICE_UNPUBLISH, FAQ_EDIT, RUN_FORCE_STOP, ADMIN_BOOTSTRAP, ADMIN_ACCOUNT_CREATE, ADMIN_LEVEL_CHANGE, ADMIN_ACCOUNT_REVOKE, ADMIN_PROFILE_UPDATE, MEMBER_WARN, REPORT_HIDE, REPORT_RESTORE, REPORT_REJECT, MEMBERSHIP_GRANT, MEMBERSHIP_REVOKE',
  target_type      VARCHAR(30)  NOT NULL COMMENT '대상 종류. 예: MEMBER, JOB_POSTING, COMPANY, CRAWL_SOURCE, INQUIRY, NOTICE, FAQ, APPLICATION_RUN, COMMUNITY_POST, COMMUNITY_COMMENT',
  target_id        VARCHAR(64)  NOT NULL COMMENT '대상 ID. 공개 ID(BIGINT)와 개인 실행 ID(UUID)를 모두 담기 위해 문자열로 저장하고 FK를 두지 않는다',
  reason           VARCHAR(500) NULL     COMMENT '사유. 정지·강제 중단·공고 삭제·병합은 API가 필수로 검사한다',
  detail_json      JSON         NULL     COMMENT '바뀐 공개 필드의 변경 전후 요약. 개인 본문·사이트 세션·원격 화면 내용은 넣지 않는다',
  created_at       DATETIME     NOT NULL COMMENT '행위 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_audit_target (target_type, target_id),
  KEY idx_audit_actor (actor_member_id, created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_member_id) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='관리자 행위 감사 로그 (WF-ADM-01, 설계서 4장). 추가 전용이며 수정·삭제하지 않는다.
DB 제약으로는 수정을 막을 수 없으므로 API용 DB 계정에는 이 표의 INSERT·SELECT 권한만 준다(마이그레이션 계정과 분리, security-and-lifecycle 3장).
보관 기간은 TD-03 운영 정책과 함께 정한다 (확인 필요).';

CREATE TABLE admin_profile (
  member_id    BIGINT       NOT NULL COMMENT '관리자 회원 ID (app_member.role = ADMIN)',
  admin_level  VARCHAR(20)  NOT NULL COMMENT '권한 단계. SUPER(최고 관리자: 관리자 계정 관리 포함) | OPERATOR(운영자: 공지·FAQ·문의·회원·신고)',
  real_name_enc  VARCHAR(400) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '실명 암호문. 새로 발급할 때는 필수이며, 이 표 도입 전 관리자만 NULL일 수 있다 (ADR-0159)',
  department   VARCHAR(100) NULL     COMMENT '소속·직무. 새로 발급할 때는 필수',
  work_phone_enc VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT '업무 연락처 암호문 (선택). 해지하면 지운다 (ADR-0159)',
  revoked_at   DATETIME     NULL     COMMENT '해지 시각 (UTC). NULL이 아니면 해지된 계정으로 되돌릴 수 없다. 해지 사유·처리자는 감사 로그에 남긴다',
  created_at   DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at   DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (member_id),
  KEY idx_admin_profile_level (admin_level, revoked_at),
  CONSTRAINT ck_admin_profile_level CHECK (admin_level IN ('SUPER', 'OPERATOR')),
  CONSTRAINT ck_admin_profile_encrypted CHECK ((real_name_enc IS NULL OR real_name_enc LIKE 'v1:%') AND (work_phone_enc IS NULL OR work_phone_enc LIKE 'v1:%')),
  CONSTRAINT fk_admin_profile_member FOREIGN KEY (member_id) REFERENCES app_member (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='관리자 권한 단계와 프로필 (WF-ADM-01, ADR-0090). 최고 관리자는 이용 중인 계정 기준 최소 1명을 유지한다';

CREATE TABLE member_sanction (
  id              BIGINT       NOT NULL AUTO_INCREMENT COMMENT '제재 기록 ID',
  member_id       BIGINT       NOT NULL COMMENT '제재 받은 회원 ID',
  sanction_type   VARCHAR(20)  NOT NULL COMMENT 'WARNING(경고, 이용 제한 없음) | SUSPEND_3D | SUSPEND_7D | SUSPEND_30D | PERMANENT',
  reason          VARCHAR(500) NOT NULL COMMENT '제재 사유',
  started_at      DATETIME     NOT NULL COMMENT '제재 시각 (UTC)',
  ends_at         DATETIME     NULL     COMMENT '기간 정지 종료 시각 (UTC). 경고·영구 정지는 NULL',
  created_by      BIGINT       NULL     COMMENT '제재한 관리자 회원 ID. 표 도입 전 정지를 옮긴 기록은 NULL',
  released_at     DATETIME     NULL     COMMENT '정지 해제 시각 (UTC). 경고는 NULL',
  released_by     BIGINT       NULL     COMMENT '해제한 관리자 회원 ID. 기간 만료 자동 해제·새 정지로 대체는 NULL',
  release_reason  VARCHAR(500) NULL     COMMENT '해제 사유. 예: 기간 만료, 새 정지로 대체, 관리자가 적은 사유',
  created_at      DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  PRIMARY KEY (id),
  KEY idx_sanction_member (member_id, started_at),
  KEY idx_sanction_expiry (released_at, ends_at),
  CONSTRAINT ck_sanction_type CHECK (sanction_type IN ('WARNING', 'SUSPEND_3D', 'SUSPEND_7D', 'SUSPEND_30D', 'PERMANENT')),
  CONSTRAINT ck_sanction_period CHECK ((ends_at IS NOT NULL) = (sanction_type IN ('SUSPEND_3D', 'SUSPEND_7D', 'SUSPEND_30D'))),
  CONSTRAINT fk_sanction_member FOREIGN KEY (member_id) REFERENCES app_member (id),
  CONSTRAINT fk_sanction_creator FOREIGN KEY (created_by) REFERENCES app_member (id),
  CONSTRAINT fk_sanction_releaser FOREIGN KEY (released_by) REFERENCES app_member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원 제재 이력. 회원 상세의 제재 이력과 기간 정지 자동 해제가 이 표를 쓴다. 관리자 계정의 이용 중지는 담지 않는다';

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

CREATE TABLE faq (
  id          BIGINT       NOT NULL AUTO_INCREMENT COMMENT 'FAQ ID',
  category    VARCHAR(20)  NOT NULL COMMENT '분류. NEW_FEATURE(신규 기능 가이드) | TROUBLESHOOTING(문제 해결 가이드) | CUSTOM_USE(맞춤 이용 가이드) | SELF_SERVICE(셀프 이용 가이드)',
  question    VARCHAR(300) NOT NULL COMMENT '질문',
  answer      TEXT         NOT NULL COMMENT '답변. 실제 보관·백업·사이트 세션 정책과 맞게 쓴다 (WF-SUP-01)',
  sort_order  SMALLINT     NOT NULL COMMENT '분류 안에서의 표시 순서',
  published   BOOLEAN      NOT NULL DEFAULT FALSE COMMENT '사용자 화면 노출 여부',
  created_by  BIGINT       NOT NULL COMMENT '작성한 관리자 회원 ID',
  created_at  DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at  DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_faq_creator FOREIGN KEY (created_by) REFERENCES app_member (id),
  CONSTRAINT ck_faq_category CHECK (category IN ('NEW_FEATURE', 'TROUBLESHOOTING', 'CUSTOM_USE', 'SELF_SERVICE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='FAQ 항목 (WF-ADM-10). 관리자가 편집하며 편집 이력은 감사 로그(FAQ_EDIT)에 남긴다';
