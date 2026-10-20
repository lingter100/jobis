# 데이터베이스

Jobis의 데이터는 **서버 공통 DB(MySQL)** 와 **사용자 PC의 개인 DB(SQLite)** 로 나뉩니다. 저장 위치의 근거는 [ADR-0003](../adr/0003-initial-implementation-baseline.md), [ADR-0006](../adr/0006-mysql-database.md), [요구사항 명세서 v0.5](../requirements.md) 3.3장입니다.

## 문서 구성

| 문서 | 내용 |
| --- | --- |
| [server-erd.md](server-erd.md) | 서버 공통 DB ERD와 도메인 규칙 |
| [server-schema.sql](server-schema.sql) | 서버 DDL. 테이블·컬럼 `COMMENT`에 로직을 적는다 |
| [desktop-erd.md](desktop-erd.md) | PC 개인 DB ERD와 도메인 규칙 |
| [desktop-schema.sql](desktop-schema.sql) | PC DDL. SQLite는 `COMMENT` 문법이 없어 `--` 주석으로 적는다 |

DDL은 설계 문서입니다. `services/api` 프로젝트를 만들 때 Flyway 마이그레이션으로 옮깁니다.

## 저장 위치

| 데이터 | 위치 |
| --- | --- |
| 공개 공고·기업·수집 이력, 최소 계정, 문의, 커뮤니티·채팅 | 서버 MySQL |
| 이력·경험·첨부·관심 조건·즐겨찾기·자소서·버전·지원 상태·승인 기록·알림 | PC SQLite |
| AI 요청의 개인 본문 | 저장하지 않음 (실행 중 메모리만) |

## 작성 범위

| 명세서 범위 | ERD |
| --- | --- |
| 필수 | 상세 (컬럼·제약·주석) |
| 후속 | 상세 |
| 제외 | 테이블만 (이름·용도·PK·FK) |

## 공통 규칙

| 항목 | 서버 MySQL | PC SQLite |
| --- | --- | --- |
| 이름 | snake_case, 테이블은 단수형 | 같음 |
| PK | `BIGINT AUTO_INCREMENT` | UUID 문자열(`TEXT`). 1행 테이블 `profile`만 `INTEGER 1` |
| 시간 | `DATETIME`, UTC | `TEXT`, ISO-8601 UTC. 연월은 그달 1일 |
| `created_at` | 모든 테이블 | 모든 테이블 |
| `updated_at` | 수정이 일어나는 테이블. 쓰기만 하는 테이블은 제외 | 같음 |
| `deleted_at` | `member`, `job_posting`, `community_post`, `community_comment`, `chat_message` | 휴지통(7일): `cover_letter`, `experience`, `attachment_file`, `career_profile` |
| 상태 값 | `VARCHAR` + 애플리케이션 enum. 허용 값은 `COMMENT`에 기록 | `TEXT` + `CHECK` 제약 |
| 서버 데이터 참조 | — | 서버 ID를 FK 없이 저장하고 화면용 값은 당시 값을 복사 |
| FK 검사 | 항상 켜짐 | 연결마다 `PRAGMA foreign_keys = ON` |
| 스키마 버전 | Flyway (이관 후) | `PRAGMA user_version` |
| 사용자 구분 | `member_id` | 계정별 DB 파일 (`member_id` 없음) |
| 미확인 값 | `NULL`. 조건 충족으로 판단하지 않음 | 같음 |

## 미확정 표기

| 표기 | 의미 |
| --- | --- |
| (확인 필요) | 사실 확인이 필요한 값. 예: MySQL 서버 버전 |
| (논의 필요) | 담당자·팀 결정이 필요한 항목 |
| (합의 필요) | 명세서·ADR의 기존 원칙을 바꾸는 설계안. 팀 합의와 문서 수정 전에는 구현하지 않음 |
