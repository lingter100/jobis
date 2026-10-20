-- =====================================================================
-- Jobis 서버 공통 DB 스키마 (MySQL)
--
-- 기준: ADR-0005 (MySQL), ADR-0003·0004, 요구사항 명세서 v0.5
-- 대상: 공개 공고·기업·수집 이력, 최소 계정, 문의, 커뮤니티·채팅
--       개인 이력·자소서·지원 상태는 PC SQLite(local-schema.sql)에 둔다.
-- 버전: MySQL 8.0 이상 전제 (확인 필요)
--
-- 공통 규칙
--  - 시간은 모두 UTC로 저장한다. created_at·updated_at은 애플리케이션(JPA Auditing)이 기록한다.
--  - 상태 값은 VARCHAR + 애플리케이션 enum으로 관리한다. 허용 값은 컬럼 COMMENT에 적는다.
--  - 조회용 인덱스는 API 쿼리 확정 후 추가한다. (확인 필요)
-- =====================================================================


-- =====================================================================
-- ① 계정
-- =====================================================================

CREATE TABLE member (
  id                BIGINT       NOT NULL AUTO_INCREMENT COMMENT '회원 ID',
  oauth_provider    VARCHAR(20)  NOT NULL COMMENT '로그인 제공자. GOOGLE (ADR-0003 6번: Google 1종으로 시작)',
  oauth_subject     VARCHAR(255) NOT NULL COMMENT '제공자가 발급한 사용자 고유값 (OIDC sub). 이메일이 아닌 이 값으로 회원을 식별한다',
  email             VARCHAR(255) NULL     COMMENT '제공자 계정 이메일. 표시용이며 식별·중복 검사에 쓰지 않는다',
  nickname          VARCHAR(30)  NOT NULL COMMENT '커뮤니티·채팅에 노출되는 이름. 중복 불가',
  role              VARCHAR(20)  NOT NULL DEFAULT 'USER' COMMENT '권한. USER | ADMIN',
  terms_agreed_at   DATETIME     NOT NULL COMMENT '이용약관 동의 시각 (UTC). 가입 시 필수 동의',
  privacy_agreed_at DATETIME     NOT NULL COMMENT '개인정보 수집·이용 동의 시각 (UTC). 가입 시 필수 동의',
  created_at        DATETIME     NOT NULL COMMENT '가입 시각 (UTC)',
  updated_at        DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at        DATETIME     NULL     COMMENT '탈퇴 시각 (UTC). NULL이면 활성 회원. 원격 계정 탈퇴이며 PC 자료 삭제와는 별개 (WF-ACC-03)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_member_oauth (oauth_provider, oauth_subject),
  UNIQUE KEY uk_member_nickname (nickname)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='Jobis 회원. 인증·권한에 필요한 최소 정보만 저장한다. 전화번호·광고 수신 동의는 받지 않는다 (WF-ACC-02)';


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
  created_at                DATETIME     NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at                DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_company_brn (business_registration_no),
  KEY idx_company_normalized_name (normalized_name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='기업. 공고 수집 시 함께 생성·갱신된다.
중복 판단 순서: 1) 사업자등록번호가 같으면 같은 기업
               2) 번호가 없으면 normalized_name + headquarters_address(시·구)가 같으면 같은 기업
               3) 이름만 같고 소재지를 모르거나 다르면 자동 병합하지 않고, 해당 공고를 NEEDS_REVIEW로 둔다 (WF-SRC-10)
이름이 같은 다른 기업이 있을 수 있으므로 name에는 UNIQUE를 걸지 않는다.';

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
  crawl_source_id     BIGINT        NOT NULL COMMENT '수집 출처 ID. FK는 ② 수집 도메인 작성 시 추가',
  source_posting_key  VARCHAR(500)  NOT NULL COMMENT '출처 사이트의 공고 식별자. 식별자가 없으면 정규화한 원문 URL. 재수집 중복 판단에 사용 (WF-SRC-06)',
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
  status              VARCHAR(20)   NOT NULL COMMENT '게시·수집 상태. PUBLISHED(검증 통과·게시) | NEEDS_REVIEW(확인 필요) | CLOSED(마감) | SOURCE_UNREACHABLE(원문 접근 실패). 접근 실패만으로 CLOSED 처리하지 않는다 (WF-SRC-08)',
  version             INT           NOT NULL DEFAULT 1 COMMENT '공고 버전. 재수집으로 일정·요강·직무·문항이 바뀌면 1 증가 (WF-SRC-07)',
  first_collected_at  DATETIME      NOT NULL COMMENT '최초 수집 시각 (UTC)',
  last_collected_at   DATETIME      NOT NULL COMMENT '최근 성공 수집 시각 (UTC). 수집 실패 시 갱신하지 않는다 (WF-SRC-11)',
  created_at          DATETIME      NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at          DATETIME      NOT NULL COMMENT '수정 시각 (UTC)',
  deleted_at          DATETIME      NULL     COMMENT '삭제 시각 (UTC). 게시 중단 등으로 숨긴 공고. PC의 자소서·지원 기록이 계속 참조하므로 행은 지우지 않는다',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_posting_source (crawl_source_id, source_posting_key),
  CONSTRAINT fk_job_posting_company FOREIGN KEY (company_id) REFERENCES company (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='채용공고. 자동 수집·검증을 통과한 공고를 저장한다. 운영자가 공고마다 수작업으로 등록하지 않는다.
조회수·즐겨찾기 수 등 집계 지표는 집계 정책이 없어 저장하지 않는다. 즐겨찾기는 PC에 저장한다 (WF-JOB-06).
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
필터에 쓰는 조건은 타입이 있는 컬럼(job_posting_intern_condition 등)에 저장한다.';

CREATE TABLE job_posting_intern_condition (
  job_posting_id         BIGINT      NOT NULL COMMENT '공고 ID (공고와 1:1)',
  conversion_type        VARCHAR(20) NULL     COMMENT '채용 연계 여부. CONVERSION(채용 연계형) | EXPERIENCE(체험형). NULL이면 미확인',
  period_months          TINYINT     NULL     COMMENT '인턴 기간(개월). 화면의 3개월 이하 / 3~6개월 / 6개월 이상은 이 값으로 계산한다. NULL이면 미확인',
  target                 VARCHAR(20) NULL     COMMENT '지원 대상. UNDERGRADUATE(대학생) | GRADUATE(졸업생) | ANY(무관). NULL이면 미확인',
  is_youth_intern        BOOLEAN     NULL     COMMENT '청년인턴 여부. NULL이면 미확인',
  english_required       BOOLEAN     NULL     COMMENT '영어성적 필요 여부. NULL이면 미확인',
  gpa_required           BOOLEAN     NULL     COMMENT '학점 조건 필요 여부. NULL이면 미확인',
  written_test_required  BOOLEAN     NULL     COMMENT '인적성·필기시험 여부. NULL이면 미확인',
  work_days_per_week     TINYINT     NULL     COMMENT '주 근무일수. 화면의 주 5일 / 주 3일 이하는 이 값으로 계산한다. NULL이면 미확인',
  remote_allowed         BOOLEAN     NULL     COMMENT '재택 가능 여부. NULL이면 미확인',
  created_at             DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at             DATETIME    NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (job_posting_id),
  CONSTRAINT fk_intern_condition_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='인턴 공고의 필터 조건 (WF-INT-02). 원문에서 확인한 값만 저장하고, NULL(미확인)을 조건 충족으로 판단하지 않는다.
계산 규칙: english_required·gpa_required·written_test_required가 모두 FALSE이면 "무스펙 인턴".
          "자소서 있음/없음"은 job_posting_position.question_status로 계산하므로 컬럼을 두지 않는다.';
