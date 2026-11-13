# 데이터베이스 설계

**중앙 MySQL이 계정·개인 자료·지원 상태 원본과 실행 원장을 보관한다. 자동 지원은 EC2의 자동 지원 실행기(runner)가 실행하며 PC에 실행 기록을 두지 않는다([ADR-0010](../adr/0010-web-first-server-auto-apply.md), [ADR-0011](../adr/0011-runner-service.md)).** [ADR-0007](../adr/0007-central-storage-and-pc-execution.md), [자체 인증 ADR-0014](../adr/0014-local-email-password-authentication.md), [Google OIDC ADR-0047](../adr/0047-google-oidc-login.md), [요구사항 v0.9](../requirements.md), [시스템 설계](../system-design.md)가 기준이다.

## 문서와 적용 순서

| 순서 | SQL / ERD | 내용 |
| --- | --- | --- |
| 1 | [server-schema.sql](server-schema.sql) / [공개·공통 ERD](server-erd.md) | 45개 실제 정의 테이블. 계정·자격증명·외부 인증 식별자·공고·수집·문의·멤버십(이용권 주문·이용 기간, ADR-0149)·자동 지원 운영(지원 사이트·runner)·관리자(감사 로그·FAQ) 및 후속 영역(커뮤니티 차단·신고 포함). 제외 기능 15개는 ERD Markdown의 개념 기록이며 실행 DDL에는 없음 |
| 2 | [personal-schema.sql](personal-schema.sql) / [개인 ERD](personal-erd.md) | 26개. 이력·경험·문서·버전·첨부 메타데이터·지원·알림 |
| 3 | [execution-schema.sql](execution-schema.sql) / [실행 ERD](execution-erd.md) | 10개. 실행(대기열·실행권)·입력 항목·전체 payload·승인·제출·파일 사본·이벤트·자동 지원 동의·사이트 세션 메타데이터·차단 기록. runner는 API를 통해서만 접근 |
| 정책 | [자료 수명과 보안](security-and-lifecycle.md) / [실행 프로토콜](execution-protocol.md) | 소유권·파일 삭제·전체 백업·운영 복구·기기/승인/중복 처리 |

SQL은 **빈 시험 DB에 적용할 설계 DDL**이다. 기존 서비스에 적용할 마이그레이션·사용자 자료 이관·암호화 구현이 아니다. API 착수 시 Flyway로 옮기고 실제 제공 MySQL 버전에서 검증한다. 후속 테이블이 정의되어 있어도 후속 기능이 첫 출시 필수가 되지는 않는다.

2026-10-23 경험 저장 구현에서 `experience.content` 원문 컬럼과 소유자별 목록 인덱스를 추가했다. API의 V2 마이그레이션은 경험·기술·출처 참조용 첨부 메타데이터 테이블 3개만 생성한다. 이미 설계 DDL을 수동 적용한 환경은 기존 행·컬럼·Flyway 이력을 확인하고 별도 전환 SQL을 준비해야 한다. 기존 자소서 본문은 자동으로 경험 데이터로 바꾸지 않는다.

## 키·참조·보관 규칙

2026-10-27 즐겨찾기·알림의 실제 서비스 스키마는 Flyway V8/V9다. 위 설계 DDL의 미래 중앙 숫자 공고 ID와 달리, 현재 공개 공고 API의 문자열 ID를 `posting_id VARCHAR(191) COLLATE utf8mb4_bin`으로 연결한다. V8은 회원·공고 PK, V9는 회원·공고·마감 시각 고유 키를 사용한다. V9의 이벤트 종류는 `FAVORITE_DEADLINE`이었고, V25에서 문의 답변 알림 `INQUIRY_ANSWERED`를 추가했다(`posting_id`·`deadline_at` NULL 허용, `inquiry_id` 추가, 종류별 필수 칼럼은 CHECK로 검사). 2026-11-11 V52에서 커뮤니티 댓글 알림 `COMMUNITY_COMMENT`를 추가했다(`post_id BIGINT NULL`과 `(member_id, post_id)` 인덱스 추가, CHECK에 `post_id` 필수 조건 추가, S15P31B103-291). `post_id`는 `inquiry_id`처럼 외래 키를 두지 않는다. 설계 DDL(`personal-schema.sql`)의 `notification`은 바꾸지 않았다. 설계 DDL의 다른 후속 알림 종류가 구현됐다는 뜻은 아니다. 설계 DDL을 이미 수동 적용한 DB에는 V8/V9를 중복 실행하지 말고 적용 이력과 기존 테이블을 먼저 대조한다. [ADR-0057](../adr/0057-favorites-notifications.md)·[실제 API 계약](../contracts/favorites-notifications.md)을 참고한다.

2026-11-09 이력·관심기업 관리(S15P31B103-324)의 실제 서비스 스키마는 Flyway V48이다. 설계 DDL과 다음이 다르다. 경력 구분·총 경력은 설계의 `profile` 대신 별도 `career_interest`(회원별 1행, 화면 전체의 revision)에 둔다. `profile`의 이름·연락처 등은 지원용 이력(`application_profile`)과 겹쳐 만들지 않았다. `interest_job_category`는 아직 없는 `job_category` 대신 고정 12개 직무 이름(`job_category_name`)을 키로 쓰고, `interest_company`는 연결할 기업 테이블이 없어 `company_id` 없이 이름과 표시 순서(`sort_order`)만 둔다. 세 테이블 모두 `app_member`만 참조하며 탈퇴 시 삭제한다. 설계 DDL은 바꾸지 않았다. [API 계약](../contracts/api.md#get-accountcareer-interests)을 참고한다.

2026-11-12 개인정보 컬럼 암호화(S15P31B103-319, [ADR-0159](../adr/0159-pii-column-encryption.md))의 실제 서비스 스키마는 Flyway V53~V55다. V53이 암호문·검색용 해시 컬럼을 만들고, V54(Java 마이그레이션)가 기존 평문을 옮기고, V55가 평문 컬럼(`app_member.real_name`·`phone_number`, `admin_profile.real_name`·`work_phone`, `inquiry.reply_email`, `application_profile.rows_json`)과 `idx_member_phone`을 지운다. 설계 DDL에는 변환 뒤의 최종 모양만 반영했다. `application_profile`(V33)은 설계 DDL에 없는 표이며 `rows_enc MEDIUMTEXT NOT NULL`과 `ck_application_profile_encrypted`를 가진다. 표·FK 수는 바뀌지 않는다.

2026-11-13 암호화 대상 확대(S15P31B103-362, [ADR-0161](../adr/0161-pii-encryption-content-scope.md))의 실제 서비스 스키마는 Flyway V56~V58이다. V56이 암호문 컬럼을 만들고, V57(Java 마이그레이션)이 기존 본문과 첨부를 옮기고, V58이 평문 컬럼(`inquiry.content`, `inquiry_message.body`, `inquiry_attachment.content`, `cover_letter.items_json`, `experience.content`·`role`·`action`·`result`)을 지운다. 새 컬럼은 모두 `MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin`이고 `v1:` 형식만 받는 CHECK를 가진다. 첨부 이미지도 `MEDIUMBLOB`이 아니라 같은 글자 형식으로 둔다. 설계 DDL에는 변환 뒤의 최종 모양만 반영했다(`server-schema.sql`의 문의 3개 표, `personal-schema.sql`의 `experience`). 실제 서비스의 `cover_letter`(V29, 문항·답변을 한 컬럼의 JSON으로 저장)는 설계 DDL의 `cover_letter`·`cover_letter_item` 구조와 다른 표이며 `items_enc MEDIUMTEXT NOT NULL`과 `ck_cover_letter_items_encrypted`를 가진다. 설계 DDL의 자소서 표는 바꾸지 않았다. 표·FK 수는 바뀌지 않는다.

- MySQL 8.0.16 이상, InnoDB, UTC. 공개 ID는 BIGINT, 개인 ID는 UUID CHAR(36) ASCII binary다. 생성/변경 시간은 API가 기록한다.
- 모든 개인 자료는 member_id를 가진다. 서버 세션 소유권 검사와 `(member_id, id)` 복합 FK를 함께 쓴다. DB FK만으로 API 접근 통제가 완성되지 않는다.
- 개인 본문·파일은 인증된 API로만 접근한다. 파일 바이트는 비공개 저장소, DB는 소유자·객체 키·해시를 가진다.
- 공고 출처 식별자는 대소문자를 구분하는 VARBINARY다. URL host/scheme과 path/query의 정규화 규칙을 구분한다.
- 불변 제출 payload와 사본은 당시 내용을 보존한다. API가 수정 금지와 삭제 수명·승인 만료·원자적 소비를 구현한다.
- 공개 통계 제안은 [별도 제안 문서](proposals/applicant-statistics.md)에 보존하며 실행 DDL에 포함하지 않는다.

## 검증

2026-10-23 당시 DDL 69개 테이블·102개 FK와 회귀 SQL을 전용 로컬 MySQL 8.0.46에서 다시 실행해 `PASS`를 확인했다. 경험 API의 V1·V2 마이그레이션과 실제 브라우저 저장도 별도 확인했다. [경험 저장 검증](../experience-storage.md), [결과·파일 해시](tests/results/20261023-mysql-8.0.46-experience.json)를 참고한다. 2026-10-26 외부 인증 식별자(`member_oauth_identity`)와 커뮤니티 차단(`community_member_block`) 테이블을 추가한 당시 DDL 71개 테이블·105개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. [결과·파일 해시](tests/results/20261026-mysql-8.0.46-community.json). 2026-10-28 이메일 인증과 탈퇴 파일 삭제 대기열을 추가한 당시 DDL은 73개 테이블·106개 FK이며, 검증기 기대값은 갱신했지만 현재 PC에 Docker 명령이 없어 실제 MySQL 재검증은 수행하지 않았다. 2026-11-03 AI 페르소나(`ai_persona`, `community_post.persona_id`)를 삭제한 당시 DDL 76개 테이블·110개 FK와 회귀 SQL `PASS`를 MySQL 8.0.46(Docker, 네트워크 차단·새 볼륨)에서 `scripts/validate-mysql-schema.py`로 확인했다. 검증기의 기대값도 76·110으로 갱신했다. [결과·파일 해시](tests/results/20261103-mysql-8.0.46-persona.json). 같은 날 본인 글 삭제 컬럼(`community_post.author_deleted_at`)을 추가한 당시 DDL도 76개 테이블·110개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. [결과·파일 해시](tests/results/20261103-mysql-8.0.46-author-delete.json). 2026-11-04 develop의 회원가입 이메일 인증 테이블(`signup_email_verification`)을 병합한 당시 DDL 77개 테이블·110개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. 검증기의 기대값도 77·110으로 갱신했다. [결과·파일 해시](tests/results/20261104-mysql-8.0.46-develop-merge.json). 같은 날 커뮤니티 주제(`community_topic`, `community_post.topic_id`)를 추가한 현재 DDL 78개 테이블·112개 FK와 회귀 SQL `PASS`를 같은 방식으로 확인했다. 검증기의 기대값도 78·112로 갱신했다. [결과·파일 해시](tests/results/20261104-mysql-8.0.46-topic.json). 다음 문단은 이전 검증 이력이다.

2026-11-12 개인정보 컬럼 암호화(S15P31B103-319) 반영 뒤 격리된 MySQL 8.0.46(STRICT, 네트워크 없음)에서 DDL 84개 테이블·122개 FK와 회귀 SQL `PASS`를 확인했다. 암호문 컬럼의 `v1:` 형식 CHECK와 휴대폰 번호 암호문·검색용 해시 짝 CHECK 7건이 `ER_CHECK_CONSTRAINT_VIOLATED(3819)`로 거부되는 것을 회귀 SQL에 추가했다. [결과·파일 해시](tests/results/20261112-mysql-8.0.46-pii-encryption.json)

2026-11-09 멤버십 표(`membership_order`·`member_membership`) 추가 후 격리된 MySQL 8.0.46(STRICT, 네트워크 없음)에서 DDL 83개 테이블·120개 FK와 회귀 SQL `PASS`를 확인했다. 새 표의 CHECK·UNIQUE 제약 14건(승인 정보 없는 `PAID`, 같은 결제 키·같은 주문의 중복, 경로와 주문의 불일치, 회수 사유 누락 등)은 별도 SQL로 거부·통과를 확인했다(ADR-0149).

`python scripts/check-database-design.py`는 중앙 스키마 구조 검사를 수행한다. MySQL 실행 검증을 대신하지 않는다. [MySQL 회귀 절차](tests/README.md)와 [변경·리뷰 기록](review-20261020.md)을 참고한다.

2026-10-20 Docker 복구 후 MySQL 8.0.46에서 DDL 70개 테이블·109개 FK와 회귀 SQL을 실제 적용해 통과했다. 2026-10-21 서버 실행 기준 개정(S15P31B103-64: PC journal·기기 테이블 제거, 대기열·사이트 세션·관리자 테이블 추가, 삭제 기능 테이블 제거) 후 MySQL 8.0.46(STRICT_TRANS_TABLES)에서 68개 테이블·101개 FK와 회귀 SQL `PASS`를 다시 확인했다. 자체 인증과 Google 외부 식별자를 추가한 현재 DDL은 70개 테이블·103개 FK이며 구조 검사 대상이고, MySQL 네이티브 회귀는 다시 실행해야 한다. [검증 절차·결과](tests/README.md)를 따른다. API/runner 구현 후의 두 연결 승인 경쟁·실제 제출·보안·복구 통합 시험은 별도이며, 이번 설계 검증과 구분한다.

## 그림

ERD 그림: [server](server-diagram.svg) · [personal](personal-diagram.svg) · [execution](execution-diagram.svg) · [통합(PK·FK 컬럼만)](database-diagram.svg). SQL에서 `python scripts/render-erd-diagrams.py`로 만든다(mmdc 필요). 스키마를 바꾸면 다시 생성한다. 제약과 규칙은 위 Markdown ERD/SQL을 기준으로 읽는다.

## 폐기한 설계

PC 브라우저 실행을 전제로 한 SQLite 실행 journal(`desktop-schema.sql`, `desktop-erd.md`, `desktop-diagram.svg`)은 ADR-0010에 따라 폐기했다. 데스크톱 전환 때 실행 위치를 다시 정하므로(ADR-0011 4번) 보류하지 않았다. 이전 설계는 커밋 `5184ab2`의 기록에서 확인할 수 있다.
