# ADR-0006: 데이터베이스로 MySQL 선택

- **상태:** 승인. 개인 자료 저장·통신·백업·실행 원장 경계는 [ADR-0007](0007-central-storage-and-pc-execution.md)로 대체됨
- **날짜:** 2026-10-20
- **결정자:** 윤선민(임시)

## 배경

ERD 작성(S15P31B103-55)을 시작하면서 스키마를 작성할 DB를 정해야 했습니다. [ADR-0003](0003-initial-implementation-baseline.md)은 공통 저장을 PostgreSQL로 정했고, 로컬 개발 환경(`infra/local/docker-compose.yml`)도 PostgreSQL(pgvector)로 구성되어 있습니다.

[ADR-0004](0004-ssafy-provided-infrastructure.md)는 공통 데이터를 별도 제공 DB 서버에 두고, 제공 DB가 PostgreSQL 개발 기준과 다르면 제공 환경 안에서 호환 방안을 평가해 별도 ADR로 기록하도록 정했습니다.

제공받은 DB는 Azure Database for MySQL(관리형 서비스)의 팀 DB(`S15P31B103`)와 접속 계정입니다. 서버에 직접 접속해 다른 DB를 설치할 수 없고, 서버를 추가로 받을 수도 없습니다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| MySQL | 제공받은 서버를 바로 사용할 수 있음 | 로컬 개발 환경(PostgreSQL)과 다름 |
| PostgreSQL (ADR-0003 기준) | 로컬 개발 환경이 이미 구성되어 있음 | 제공받은 서버와 다르고, 별도 서버를 받을 수 없음. 유료 DB 구매·EC2 중복 배치는 ADR-0004에서 제외 |

## 결정

공통 DB는 제공받은 MySQL을 사용합니다. 대상은 공개 공고·기업·수집 이력, 최소 계정 정보, 문의, 커뮤니티·채팅 등 서버에 두는 공유 데이터입니다.

- 개인 이력·경험·자소서·지원 상태·승인 기록의 원본은 ADR-0003대로 사용자 PC의 SQLite에 저장하며, 이 결정의 대상이 아닙니다.
- AI 요청의 개인 본문은 서버 DB에 저장하지 않습니다.
- pgvector 등 벡터 검색 도구는 ADR-0003 9번대로 초기 필수 의존성이 아닙니다. 필요해지면 측정 후 별도 ADR로 결정합니다.

서버 버전은 아직 확인하지 않았으므로 MySQL 8.0 이상을 전제로 합니다. (확인 필요) 버전을 확인하면 이 문서를 갱신합니다.

### 스키마 설계 원칙 (서버 MySQL)

| 항목 | 규칙 |
| --- | --- |
| 이름 | 테이블·컬럼 모두 snake_case, 테이블은 단수형 |
| PK | `BIGINT AUTO_INCREMENT` |
| 문자셋 | `utf8mb4`, 콜레이션 `utf8mb4_0900_ai_ci` |
| 엔진 | InnoDB |
| 상태 값 | MySQL `ENUM` 타입 대신 `VARCHAR`에 저장하고 애플리케이션 enum으로 관리 |
| FK | DB 제약으로 설정 |
| 시간 | `DATETIME`에 UTC로 저장 |
| `created_at` | 모든 테이블 |
| `updated_at` | 수정이 일어나는 테이블. 쓰기만 하는 테이블(이력·좋아요·투표·메시지·연결 테이블 등)은 제외 |
| `deleted_at` | 소프트 삭제가 필요한 테이블에만 (`app_member`, `job_posting`, `community_post`, `community_comment`, `chat_message`) |

## 결과

- ERD와 테이블 정의서는 `docs/database/`에 작성합니다.
- ADR-0003의 공통 DB 엔진(PostgreSQL)은 이 ADR로 대체되며, ADR-0003의 상태에 표시합니다.
- [기술 스택](../tech-stack.md)의 공통 DB 항목을 MySQL로 갱신합니다.
- 로컬 개발 환경(`infra/local/docker-compose.yml`, `.env.example`)은 PostgreSQL 구성 그대로 남아 있으며, 인프라 담당이 별도로 반영합니다.
- DB 구성을 다시 바꾸게 되면 이 ADR을 수정하지 않고 새 ADR을 작성해 대체합니다.
