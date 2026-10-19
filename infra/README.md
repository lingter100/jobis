# infra

배포·운영 및 로컬 개발 환경 구성을 둡니다.

| 경로 | 내용 | 상태 |
| --- | --- | --- |
| `local/` | 로컬 개발용 PostgreSQL(pgvector)·Redis | 사용 가능 |
| (예정) `docker/` | 서비스별 운영 Dockerfile 공용 설정 | 배포 방식 결정 후 |
| (예정) `ci/` | CI/CD 파이프라인 보조 스크립트 | CI 도구 결정 후 |

## 로컬 의존 서비스 실행

저장소 루트에서 실행합니다.

```bash
cp .env.example .env
docker compose --env-file .env -f infra/local/docker-compose.yml up -d
docker compose --env-file .env -f infra/local/docker-compose.yml down      # 종료
```
