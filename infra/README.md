# 인프라

CPU 서비스는 제공 예정 EC2, 중앙 DB는 별도 제공 MySQL, 모델은 승인 후 미배정 SSAFY 공용 GPU를 사용한다. 추가 지출은 0원이다. 실제 배정·연결·배포 완료를 의미하지 않는다.

## 로컬 개발

저장소 루트에서 `.env.example`을 `.env`에 복사한 뒤 실행한다.

```bash
docker compose --env-file .env -f infra/local/docker-compose.yml config --quiet
docker compose --env-file .env -f infra/local/docker-compose.yml up -d mysql
```

MySQL 8.0의 CHECK를 지원하는 8.0.16 이상을 요구한다. 실제 제공 서버 버전·권한을 확인한 후 이미지 digest와 호환 버전을 고정한다. 기본 포트는 localhost에만 노출하며 로컬 예시 비밀번호는 운영에 쓰지 않는다. Redis는 `--profile cache`를 명시한 시험에서만 시작한다.

DDL은 자동 초기화로 연결하지 않았다. [DB 안내](../docs/database/README.md)의 순서대로 비어 있는 **시험 DB**에 적용하고 실제 MySQL 회귀 시험을 통과한 뒤 Flyway로 옮긴다.

이전 PostgreSQL 개발 볼륨은 보존한다. MySQL의 새 `mysql-data` 볼륨과 섞지 않으며 전환을 위해 `down -v`·초기화·기존 볼륨 삭제를 실행하지 않는다. 실제 데이터 이관은 이 작업에 포함하지 않는다.

## 개인 파일·운영 복구

비공개 파일은 제공 EC2의 영속 볼륨을 인증 API 뒤에 두는 것을 초기 배치로 한다. 공개 정적 경로에 노출하지 않는다. 별도 제공 DB와 파일 볼륨의 암호화·용량·백업 위치·이용 종료일은 실제 제공 조건을 확인한다.

DB와 파일의 일관된 백업, 별도 복구 위치·키 보호·삭제 전파·서버 종료 전 내보내기를 시험해야 외부 개인 자료를 받을 수 있다. 같은 볼륨의 사본만으로 재해 복구 완료라고 판단하지 않는다. 상세는 [자료 수명과 보안](../docs/database/security-and-lifecycle.md)을 따른다.

2026-10-20 Docker Desktop 시작 오류로 이 변경의 실제 컨테이너 기동·MySQL DDL 적용은 미실행이다. 정적 검사와 네이티브 DB 실행 결과를 구분한다.
