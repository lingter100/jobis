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
  crawl_source_id     BIGINT        NOT NULL COMMENT '수집 출처 ID. crawl_source가 뒤에 정의되므로 FK는 ② 수집 끝에서 ALTER로 추가한다',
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
  snapshot        JSON      NOT NULL COMMENT '이 버전 시점의 공고 전체(직무·문항 포함, 각 ID 포함). PC 자소서가 작성 당시 문항을 다시 보여줄 때 사용한다',
  crawl_run_id    BIGINT    NULL     COMMENT '이 버전을 만든 수집 실행 ID. 운영자 보정으로 생긴 버전은 NULL',
  created_at      DATETIME  NOT NULL COMMENT '버전 생성 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_job_posting_version (job_posting_id, version),
  CONSTRAINT fk_version_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_version_crawl_run FOREIGN KEY (crawl_run_id) REFERENCES crawl_run (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='공고 변경 기록 (WF-SRC-07). 변경이 생길 때마다 전체 스냅샷을 남긴다.
공고가 바뀌어도 PC의 기존 자소서 질문·답변을 자동으로 덮어쓰지 않으며, 자소서는 사용한 공고 버전을 기록한다.';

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
  CONSTRAINT fk_correction_member FOREIGN KEY (corrected_by) REFERENCES member (id)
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
  member_id          BIGINT       NOT NULL COMMENT '문의한 회원 ID. 회원만 문의할 수 있다. 로그인 문제(ACCOUNT) 문의는 로그인 전에 보내야 할 수 있다는 점에 유의',
  inquiry_type       VARCHAR(30)  NOT NULL COMMENT '문의 유형. SERVICE(서비스 이용) | COVER_LETTER(자기소개서 작성·관리) | AUTO_APPLY(지원서 자동 입력) | JOB_POSTING(채용공고) | ACCOUNT(계정·로그인) | BUG_REPORT(오류 신고) | OTHER(기타)',
  content            TEXT         NOT NULL COMMENT '문의 내용. PC 개인 자료가 자동으로 첨부되지 않는다 (명세서 3.3)',
  reply_email        VARCHAR(255) NOT NULL COMMENT '답변 받을 이메일',
  job_posting_id     BIGINT       NULL     COMMENT '공고 오류 신고일 때 대상 공고 ID (WF-JOB-09). 그 외에는 NULL',
  status             VARCHAR(20)  NOT NULL COMMENT '처리 상태. RECEIVED(접수) | IN_PROGRESS(처리 중) | ANSWERED(답변 완료) | CLOSED(종료)',
  answer             TEXT         NULL     COMMENT '운영자 답변. 앱 안에서 조회한다. 문의 1건에 답변 1건',
  answered_by        BIGINT       NULL     COMMENT '답변한 운영자 회원 ID (role = ADMIN)',
  answered_at        DATETIME     NULL     COMMENT '답변 시각 (UTC)',
  closed_at          DATETIME     NULL     COMMENT '종료 시각 (UTC). 보관 기간 계산의 기준',
  privacy_agreed_at  DATETIME     NOT NULL COMMENT '문의용 개인정보 수집·이용 동의 시각 (UTC). 동의 없이 접수하지 않는다 (WF-SUP-04)',
  created_at         DATETIME     NOT NULL COMMENT '접수 시각 (UTC)',
  updated_at         DATETIME     NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_inquiry_no (inquiry_no),
  CONSTRAINT fk_inquiry_member FOREIGN KEY (member_id) REFERENCES member (id),
  CONSTRAINT fk_inquiry_job_posting FOREIGN KEY (job_posting_id) REFERENCES job_posting (id),
  CONSTRAINT fk_inquiry_answered_by FOREIGN KEY (answered_by) REFERENCES member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='서비스 문의 (WF-SUP-02~04).
보관: 종료(closed_at) 후 30일이 지나면 배치로 첨부 파일과 행을 실제 삭제한다. deleted_at은 두지 않는다.
보관 기간은 기술 기본값이며 외부 공개 전 TD-03에서 확정한다 (확인 필요). 화면 안내문의 "1년"과 맞춰야 한다.';

CREATE TABLE inquiry_attachment (
  id             BIGINT       NOT NULL AUTO_INCREMENT COMMENT '문의 첨부 ID',
  inquiry_id     BIGINT       NOT NULL COMMENT '문의 ID',
  file_path      VARCHAR(500) NOT NULL COMMENT '서버 디스크의 저장 경로. 보관 위치는 인프라 담당과 협의 (논의 필요)',
  original_name  VARCHAR(255) NOT NULL COMMENT '사용자가 올린 파일 이름',
  content_type   VARCHAR(50)  NOT NULL COMMENT '파일 MIME 형식. 이미지만 허용 (예: image/png, image/jpeg). 영상은 받지 않는다',
  size_bytes     INT          NOT NULL COMMENT '파일 크기(바이트). 5MiB(5,242,880) 이하',
  created_at     DATETIME     NOT NULL COMMENT '업로드 시각 (UTC)',
  PRIMARY KEY (id),
  CONSTRAINT fk_attachment_inquiry FOREIGN KEY (inquiry_id) REFERENCES inquiry (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='문의 첨부 이미지. 문의 1건에 최대 3개, 각 5MiB 이하 (구현 기준 2.3). 사용자가 직접 선택한 파일만 받는다 (WF-SUP-04).
화면의 "이미지·영상, 20MB" 표기는 이 기준에 맞춰 수정이 필요하다.';


-- =====================================================================
-- ③ AI 이용 한도
-- =====================================================================

CREATE TABLE ai_usage (
  id             BIGINT      NOT NULL AUTO_INCREMENT COMMENT 'AI 이용량 ID',
  member_id      BIGINT      NOT NULL COMMENT '회원 ID',
  usage_date     DATE        NOT NULL COMMENT '집계 날짜. 날짜를 나누는 기준 시간대(UTC 또는 KST)는 (확인 필요)',
  task_type      VARCHAR(30) NOT NULL COMMENT 'AI 작업 종류. JOB_ANALYSIS(공고 분석) | DRAFT(초안 생성) | REVISION(첨삭) | EXPERIENCE_MATCH(경험 매칭) | FORM_MAPPING(양식 매핑)',
  request_count  INT         NOT NULL DEFAULT 0 COMMENT '해당 날짜·작업의 요청 수. 요청을 받을 때 1 증가시키고 한도와 비교한다',
  created_at     DATETIME    NOT NULL COMMENT '생성 시각 (UTC)',
  updated_at     DATETIME    NOT NULL COMMENT '수정 시각 (UTC)',
  PRIMARY KEY (id),
  UNIQUE KEY uk_ai_usage (member_id, usage_date, task_type),
  CONSTRAINT fk_ai_usage_member FOREIGN KEY (member_id) REFERENCES member (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
  COMMENT='회원별 AI 요청 한도 확인용 일별 집계 (WF-APP-03, WF-AI-09).
요청 본문·결과는 저장하지 않는다 (WF-NFR-02). 요청별 기록은 운영 로그(본문 제외)로 남긴다.
한도 값은 테이블이 아닌 서버 설정으로 관리하며, 실제 값은 V-02 측정 후 정한다.';
