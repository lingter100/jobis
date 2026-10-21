# ADR-0009: 수집 결과를 공유 MySQL 수집기 전용 표로 공유

- **상태:** 제안 (윤홍준 선택, 공통 DB 소유자 윤선민 확인 전)
- **날짜:** 2026-10-21
- **결정자:** 윤홍준

## 배경

공고 수집기([ADR-0008](0008-job-posting-collector.md))는 수집 결과를 각자 PC의 `services/ai/data/jobs.db`(SQLite)에 저장한다. 수집 한 번에 몇 시간이 걸리고 고용24 등 출처에 요청을 보내므로, 팀원이 각자 수집하면 데이터가 서로 다르고 출처 부담도 늘어난다. 팀원 모두가 같은 공고 데이터로 채용달력 화면과 API를 확인할 방법이 필요했다.

이미 정해진 기준:

- 공통 데이터는 제공받은 Azure Database for MySQL에 둔다 ([ADR-0004](0004-ssafy-provided-infrastructure.md), [ADR-0006](0006-mysql-database.md)). 2026-10-21 접속 확인 결과 MySQL `8.0.46-azure`, TLS 필수, 팀 계정은 `S15P31B103` DB 전체 권한이다.
- 시스템 설계와 역할 분담(`docs/team-work-allocation.md`)은 "수집기는 DB에 직접 쓰지 않고 내부 수집 API로 결과를 전달한다", 공통 DB 스키마는 윤선민 담당으로 정했다. 그러나 Spring API와 수집 API는 아직 없고, `docs/database/server-schema.sql`의 `crawl_*`·`job_posting*` 표는 실제 DB에 적용되지 않은 설계 DDL이다.
- 추가 지출 0원이므로 별도 PostgreSQL 서버 등은 쓰지 않는다 (ADR-0004).

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| A. 공유 MySQL에 수집기 전용 `collector_*` 표를 두고 수집기가 올림, 팀원은 내려받아 로컬 SQLite로 사용 | 지금 바로 모두 같은 데이터. 팀 ERD 표(`crawl_*`·`job_posting*`)와 API 소유 영역을 건드리지 않음. 기존 수집기·API 코드(SQLite)를 그대로 씀 | "수집기는 DB에 직접 쓰지 않음" 원칙의 예외. 공유 DB에 ERD 밖의 표가 생김 |
| B. 팀 ERD의 `crawl_*`·`job_posting*` 표를 만들어 수집기가 직접 씀 | 최종 스키마와 일치 | 윤선민 담당 스키마·마이그레이션을 수집기가 먼저 정하게 됨. 수집 API 원칙 위반 |
| C. DB 없이 SQLite 파일을 공유 | 규칙 위반 없음 | 수동 전달, 버전이 어긋나기 쉬움 |
| D. 수집기 저장 계층을 MySQL로 전부 교체 | 공유 DB가 유일한 원본 | SQL 109곳을 MySQL용으로 바꿔야 함. 매 수집 단계가 원격 DB 왕복이라 느리고 오프라인 시험이 어려움 |

## 결정

A를 택한다.

- **쓰는 곳은 한 곳.** 수집은 수집 담당 PC(이후 제공 EC2)에서만 돌린다. 그곳의 SQLite가 수집 작업 저장소이고, `python -m collector.shared_db publish`(또는 `COLLECTOR_PUBLISH=1`일 때 `collector.daily` 마지막 단계)가 공유 MySQL로 올린다.
- **표 구성.** 로컬 표마다 `collector_<표 이름>`(칸은 그대로 + `synced_at`)을 둔다. `collector_schema`(원래 SQLite 정의), `collector_deleted`(지운 행), `collector_publish`(끝까지 마친 올리기 기록)를 함께 둔다. 문자셋 utf8mb4, 시각은 UTC, 문자 키는 대소문자 구분(`utf8mb4_bin`).
- **증분.** 행마다 해시를 비교해 바뀐 행만 올리고, 지운 행은 `collector_deleted`에 남긴다. 받는 쪽은 마지막으로 끝까지 마친 `published_at`까지만 받아 올리는 도중의 반쪽 데이터를 받지 않는다.
- **팀원.** `python -m collector.shared_db pull`로 자기 로컬 SQLite에 받는다. 처음 받을 때는 로컬 수집 표를 비우고 받는다. 공고 번호가 같으므로 같은 주소가 같은 공고를 연다.
- **안전장치.** 내려받은 DB에서는 올리지 않고, 올리는 DB에는 내려받지 않는다(`--force`로만 무시).
- 접속 정보는 저장소 루트 `.env`의 `COLLECTOR_MYSQL_*`에만 둔다. 커밋하지 않는다.
- 원문 캡처 이미지(약 1.2GB)는 올리지 않는다. 웹은 원문 HTML을 먼저 보여 주고, API는 로컬에 이미지가 있을 때만 주소를 내려준다.

## 결과

- 첫 올리기: 41,162행(공고 12,500, 원문 12,386 등) 33초. 빈 DB로 내려받기 24초. 내려받은 DB의 채용달력 응답(8,756건)이 수집 DB와 같음을 확인했다.
- `collector_*` 표는 수집 작업용 임시 공유 영역이다. Spring 수집 API가 생기면 수집기는 그 API로 결과를 보내고, 공고는 팀 ERD의 `job_posting*`·`crawl_*`에 API가 저장한다. 그때 이 ADR을 대체하고 `collector_*` 표 정리 계획을 정한다.
- ADR-0006의 명명 규칙(단수형 표 이름 등)과 다르다. 팀 ERD 표가 아니라 수집기 SQLite를 그대로 옮긴 표이기 때문이다.
- 윤선민(공통 DB 소유)의 확인이 필요하다. 반대하면 C(파일 공유)로 돌아간다.
- 의존성 `pymysql`을 `services/ai`에 추가했다 (AI 공통 의존성 담당 김태민 확인 필요).
