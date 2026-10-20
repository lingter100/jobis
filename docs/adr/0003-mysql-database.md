# ADR-0003: 데이터베이스로 MySQL 선택

- **상태:** 승인
- **날짜:** 2026-10-20
- **결정자:** 윤선민(임시)

## 배경

ERD 작성(S15P31B103-55)을 시작하면서 스키마를 작성할 DB를 정해야 했습니다. [기술 스택](../tech-stack.md)에는 PostgreSQL이 추천안으로 적혀 있고, 로컬 개발 환경(`infra/local/docker-compose.yml`)도 PostgreSQL(pgvector)로 구성되어 있습니다.

프로젝트용으로 제공받은 DB는 Azure Database for MySQL(관리형 서비스)의 팀 DB(`S15P31B103`)와 접속 계정입니다. 서버에 직접 접속해 다른 DB를 설치할 수 없고, 서버를 추가로 받을 수도 없습니다.

AI 파트에서는 PostgreSQL을 사용해야 한다는 의견이 있습니다. (확인 필요) AI 기능의 데이터 저장 위치와 범위는 아직 정해지지 않았습니다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| MySQL | 제공받은 서버를 바로 사용할 수 있음 | 로컬 개발 환경(PostgreSQL)과 다름. AI 파트의 PostgreSQL 사용 의견과 맞지 않음 |
| PostgreSQL (기존 추천안) | 로컬 개발 환경이 이미 구성되어 있음. 추천안의 pgvector와 연결됨 | 제공받은 서버와 다르고, 별도 서버를 받을 수 없음 |

## 결정

AI를 제외한 서비스 데이터는 제공받은 MySQL을 사용하고, ERD와 테이블 정의서를 MySQL 기준으로 작성합니다.

AI 기능의 데이터 저장소(MySQL 사용 여부, PostgreSQL 필요 여부와 위치)는 AI 파트와 정합니다. (논의 필요)

서버 버전은 아직 확인하지 않았으므로 MySQL 8.0 이상을 전제로 합니다. (확인 필요) 버전을 확인하면 이 문서를 갱신합니다.

### 스키마 설계 원칙

| 항목 | 규칙 |
| --- | --- |
| 이름 | 테이블·컬럼 모두 snake_case, 테이블은 단수형 |
| PK | `BIGINT AUTO_INCREMENT` |
| 문자셋 | `utf8mb4`, 콜레이션 `utf8mb4_0900_ai_ci` |
| 엔진 | InnoDB |
| 상태 값 | MySQL `ENUM` 타입 대신 `VARCHAR`에 저장하고 애플리케이션 enum으로 관리 |
| FK | DB 제약으로 설정 |
| `created_at` | 모든 테이블 |
| `updated_at` | 수정이 일어나는 테이블. 쓰기만 하는 테이블(이력·좋아요·투표·메시지·연결 테이블·알림 등)은 제외 |
| `deleted_at` | 소프트 삭제가 필요한 테이블에만 (`member`, `cover_letter`, `community_post`, `community_comment`, `job_posting`) |

## 결과

- ERD와 테이블 정의서는 `docs/database/`에 MySQL 기준으로 작성합니다.
- [기술 스택](../tech-stack.md)의 기존 DB 항목(PostgreSQL)은 그대로 두고 MySQL 항목을 추가합니다.
- AI 영역 테이블은 ERD에 테이블만 작성하고, 저장 위치는 AI 파트와 논의 후 확정합니다. (논의 필요)
- 로컬 개발 환경(`infra/local/docker-compose.yml`, `.env.example`)은 PostgreSQL 구성 그대로 남아 있으며, 인프라 담당이 별도로 반영합니다.
- AI 파트와의 논의 결과로 DB 구성을 바꾸게 되면 이 ADR을 수정하지 않고 새 ADR을 작성해 대체합니다.
