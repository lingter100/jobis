# 운영 및 복구

명령은 배포 서버의 **해당 커밋을 checkout한 저장소**에서 실행한다. Jenkins에서는 `jobis-builder` agent가 같은 스크립트를 호출한다. 명령의 예시 SHA를 임의 문자열로 대신하지 말고 실제 검사·빌드한 40자리 커밋 SHA를 사용한다.

## 정상 배포

`Jenkinsfile`은 checkout한 브랜치가 `develop` 또는 `master`인지 검사하고, `develop`은 `dev`, `master`는 `prod`로 연결한다. 순서는 브랜치별로 다르다([ADR-0166](../adr/0166-dev-deploy-before-verify.md)).

- **master:** checkout → Verify and build → Backup and deploy. 서비스 시험을 통과해야 배포하며 중간 실패는 후속 단계를 막는다.
- **develop:** checkout → Build images → Backup and deploy → Schedule verification. 배포 스크립트 검사와 런타임 이미지 빌드 뒤 바로 배포하고, 서비스 시험과 필요한 데스크톱 EXE 생성·게시는 별도 후속 job에서 함께 실행한다. 배포 뒤 시험이 실패하면 빌드가 실패로 끝나고 Mattermost로 다시 알린다. 개발 서버는 자동으로 되돌리지 않는다. 그 사이 develop에 더 새 커밋이 올라오면 남은 작업을 멈추고 다음 빌드가 이어서 검사한다.

`ci.sh <dev|prod> [all|build|verify]`의 `build`는 배포 스크립트 검사와 런타임 이미지 생성, `verify`는 서비스 시험, 기본값 `all`은 둘 다 실행한다.

개발의 순수 문서 변경은 [ADR-0178](../adr/0178-cicd-post-deploy-and-desktop-inputs.md)에 따라 생략한다. 마지막 전체 검증 SHA는 `/var/lib/jobis/ci-verification/develop.json`에 후속 job만 기록한다. 실패·취소·새 커밋 인계는 기준을 갱신하지 않고 누적 코드 변경·기준 없음·파손·빈 diff는 전체 실행한다. `FORCE_DEPLOY`로 수동 전체 재실행할 수 있으며 master는 항상 사전 검사 후 배포한다.

개발 배포 뒤 `jobis-post-deploy`를 비동기로 예약하고 main job은 끝난다. 후속 job은 단일 executor에서 실행하며15초 대기 예약은 합치고 가장 최근 배포 SHA를 읽는다. 새 커밋 감시와 실패/인계 뒤 보관 정리도 유지한다. main 성공은 배포 상태 확인이며 전체 시험 성공은 별도 job과 GitLab `jobis/post-deploy` 상태를 확인해야 한다. 전체 검증이 끝나기 전에 master로 승격하지 않는다.

앱은 Git 입력과 패키징 OAuth 설정 및 공개 EXE 해시가 같을 때 기존 버전을 유지한다. 웹 SHA와 앱 원본 SHA가 달라도 이 입력 동등성 검증을 통과한 경우만 허용하며 원본 EXE·manifest의 SHA·버전을 다시 표시하지 않는다. 입력·비공개 기록이 바뀌거나 없으면 새로 만든다. 같은 SHA의 캐시 입력이 달라지면 새 커밋을 만든다. 설정 값을 포함한 입력 해시는 비공개 상태 파일에만 저장하고 로그·공개 다운로드 metadata에 노출하지 않는다.

웹 Dockerfile은 Next.js 정적 생성 뒤 별도 계층에서 SHA·환경 release JSON을 쓴다. 웹 소스와 공개 설정이 같을 때 정적 빌드를 재사용하지만, API origin·OAuth ID가 달라지면 다시 생성한다. SHA 파일과 이미지 라벨 대조 및 앱 게시의 SHA 일치 검사는 유지한다. 실측과 한계는 [EXP-0189](../records/experiments/0189-cicd-web-cache-and-docs-skip.md)를 참고한다.

2026-10-22 추가 승인으로 **운영 배포에는 개발 DB 전체 스냅샷의 복원이 포함된다.** 아래 이미지·기본 백업 절차에 더해 [DB 전체 반영](database-promotion.md)의 사전 복원 시험·데이터 검증·실패 시 DB 복구를 수행한다. 운영 전용 데이터가 다음 배포에 삭제되는 정책이므로 개발을 데이터 기준으로 관리한다. 기존 `rollback.sh` 수동 이미지 복원과 구분한다.

현재 배포는 환경별 Compose 컨테이너 한 세트를 교체한다. 교체·API healthy 대기 중 웹이 잠시 내려가 외부 요청에 502가 반환될 수 있다. 개발 #3 교체에서 수십 초의 중단을 관측했으며 무중단 배포를 보장하지 않는다. 사용이 적은 시간에 운영 배포하고 완료 후 외부 상태를 확인한다. 블루그린 배포는 이번 구성에 포함하지 않는다.

| 단계         | 실제 구현                                                             |
| ------------ | --------------------------------------------------------------------- |
| 웹 검사      | Docker `test` stage에서 잠금 파일 기반 의존성 설치·ESLint             |
| API 검사     | Docker `test` stage에서 Java 21·Maven `clean verify`                  |
| AI 검사      | Docker `test` stage에서 frozen uv 의존성·pytest                       |
| 런타임 빌드  | API·AI 런타임 이미지, 환경별 공개 API origin을 넣은 Next.js 정적 빌드 |
| 배포 전 백업 | 해당 환경 MySQL 스키마를 TLS 인증서·호스트 검증 후 dump               |
| 배포         | 해당 환경 Compose `up --detach --wait --wait-timeout 180`             |
| 상태 확인    | 웹·API·AI·CSRF 응답과 웹 release manifest의 커밋 SHA 대조             |
| 성공 기록    | 환경별 `current`·`previous` symlink 변경                              |

이미지 이름은 `jobis/api:<SHA>`, `jobis/ai:<SHA>`, `jobis/web:<dev|prod>-<SHA>`다. 배포 시 실제 로컬 image ID를 `release.env`의 `API_IMAGE`, `AI_IMAGE`, `WEB_IMAGE`에 고정하고 Compose는 이 ID로 실행한다. 같은 커밋 태그를 다시 빌드하거나 바꿔도 이미 기록한 릴리스의 image ID를 덮어쓰지 않는다. 웹은 빌드 시점에 공개 주소가 고정되므로 개발 이미지의 환경 변수만 바꿔 운영에 재사용하지 않는다.

Docker가 같은 SHA의 재빌드로 태그를 잃은 과거 manifest를 제거하지 않도록 `jobis/api-retained:<SHA>`, `jobis/ai-retained:<SHA>`, `jobis/web-retained:<dev|prod>-<SHA>` 태그를 추가로 보존한다. `release.env`에는 각 `*_IMAGE_ANCHOR`도 기록하고, `/var/lib/jobis/images/<api|ai|web>/<태그>.env`에 최초 `IMAGE_ID`·`IMAGE_ANCHOR`를 원자적으로 저장한다. API·AI는 두 환경에서 같은 SHA의 최초 이미지를 공유하고 웹만 환경별로 보존한다.

같은 SHA를 재빌드해도 기존 보존 태그·최초 기록을 덮어쓰지 않는다. 배포와 자동·수동 복구는 실제 Docker의 ID·보존 태그가 기록과 일치해야 진행한다. 보존 태그 필드가 없는 이전 릴리스를 자동 변경하거나, 태그만 남고 최초 기록이 없는 이미지를 임의 채택하지 않는다. 이미지를 바꾸려면 새 커밋으로 검사·배포한다. 참조 릴리스가 남아 있는 동안 보존 태그와 최초 기록을 삭제하지 않는다.

Dockerfile의 기반 이미지와 백업용 MySQL 클라이언트는 공식 registry의 `tag@sha256`로 고정했다. Dockerfile의 APT 설치 저장소 등 모든 외부 의존성을 시점별 스냅샷으로 고정한 것은 아니므로 재빌드 결과가 항상 바이트 단위로 동일하다고 보장하지 않는다. 복구는 다시 빌드한 태그 대신 보존한 실제 image ID를 사용한다.

수동 점검·복구를 위한 동일 명령:

```bash
git status --short
git rev-parse HEAD
bash infra/deploy/ci.sh dev
bash infra/deploy/deploy.sh dev "$(git rev-parse HEAD)"
```

운영은 두 명령의 `dev`를 `prod`로 바꾼다. 수동 실행도 Jenkins와 같은 `/var/lib/jobis/deploy.lock`을 사용한다. Jenkins agent 1 executor와 이 서버 잠금으로 서로 다른 브랜치·수동 배포가 겹치지 않게 한다. `disableConcurrentBuilds()`만으로 두 branch job 사이가 직렬화되는 것은 아니다.

## 서버 경로

| 경로                                                    | 용도                                                |
| ------------------------------------------------------- | --------------------------------------------------- |
| `/etc/jobis/dev.env`, `/etc/jobis/prod.env`             | API의 환경별 DB·서버 비밀, 제한된 읽기 권한         |
| `/etc/jobis/dev-ai.env`, `/etc/jobis/prod-ai.env`       | AI·공고 설정, API 개인 DB 자격증명 제외             |
| `/var/lib/jobis/dev`, `/var/lib/jobis/prod`             | 환경별 배포 상태                                    |
| `releases/<SHA>/compose.yml`, `release.env`             | 해당 버전의 Compose·공개 배포 메타데이터            |
| `current`, `previous`                                   | 현재·이전 정상 배포 경로                            |
| `backups/<UTC>-<SHA>.sql.gz`                            | Flyway 실행 전 해당 DB 스키마 백업                  |
| `/var/lib/jobis/deploy.lock`                            | Jenkins·수동 배포 공통 잠금                         |
| `/var/lib/jobis/images/<api\|ai\|web>/<태그>.env`       | image ID·보존 태그 최초 기록, API·AI는 환경 간 공유 |
| `/var/lib/jobis-builder`                                | 전용 빌드 agent의 홈·작업 영역                      |
| Docker volume `jobis-dev_ai-data`, `jobis-prod_ai-data` | 환경별 공고 SQLite·이미지·캐시                      |

환경 파일은 Docker raw env 형식인 `KEY=value`로 작성한다. 값에 shell 따옴표를 추가하지 않으며 쉘의 `source`로 실행하지 않는다. 비밀번호에 `$`가 있어도 Compose가 다시 치환하지 않게 `format: raw`를 사용한다. `release.env`는 이미지 ID·태그·포트·비밀 파일 **경로**만 기록하고 비밀 값은 포함하지 않는다. 개발·운영 API 환경 파일이 모두 있으면 배포 전 MySQL host·port·database가 같은지 검사하고 같은 스키마의 공유를 거부한다.

## 상태 확인

```bash
curl --fail https://k15b103.p.ssafy.io:28443/health/web
curl --fail https://k15b103.p.ssafy.io:28443/health/api
curl --fail https://k15b103.p.ssafy.io:28443/health/ai
curl --fail https://k15b103.p.ssafy.io:28443/.well-known/jobis-release.json
```

운영 확인은 포트를 `18443`으로 바꾼다. Jenkins의 배포 스크립트는 loopback으로 내부 경로를 확인하므로 **외부 HTTPS·인증서·방화벽 검증은 별도로** 수행한다. 빈 공고 DB가 열리고 API가 정상 응답하는 것은 실제 공고 수집·공유 DB 동기화 성공과 다르다. 로그인은 계정 생성·재로그인·로그아웃·세션 쿠키·CSRF까지 별도 확인한다.

현재 Compose 상태 조회 예시:

```bash
release=$(readlink -f /var/lib/jobis/dev/current)
docker compose --project-name jobis-dev --project-directory "$release" \
  --env-file "$release/release.env" -f "$release/compose.yml" \
  -f "$release/compose.dev.yml" ps
docker compose --project-name jobis-dev --project-directory "$release" \
  --env-file "$release/release.env" -f "$release/compose.yml" \
  -f "$release/compose.dev.yml" logs --tail 100
```

운영 상태를 조회할 때는 경로·프로젝트를 `prod`로 바꾸고 `compose.dev.yml`은 제외한다. 개발 overlay는 API의 전용 DB 네트워크·CA truststore 연결에만 사용하며 운영에 적용하지 않는다. 독립 프로젝트 `jobis-dev-db`의 DB·볼륨은 앱 배포·롤백으로 교체하지 않는다.

비밀·개인 본문·첨부가 로그에 출력되지 않는지 먼저 확인한 뒤 공유한다. 전체 `docker inspect`나 환경 파일을 채팅·이슈에 붙이지 않는다.

## 공개 공고 자료 동기화

일반 배포는 환경별 AI 데이터 볼륨을 보존하지만 중앙 수집 DB의 공고를 자동으로 복제하지 않는다. 해당 환경을 정상 배포한 뒤, 같은 커밋의 저장소에서 공개 공고 동기화를 실행한다.

```bash
bash infra/deploy/pull-public-data.sh dev
bash infra/deploy/pull-public-data.sh prod
```

각 명령은 해당 환경의 `current/release.env`에 고정된 AI image ID와 `jobis-<환경>_ai-data` 볼륨을 사용한다. 배포와 같은 잠금을 사용하므로 동시에 배포하지 않는다. 두 환경의 공고 원본은 운영 Azure의 공개 `collector_*` 테이블이며, 개발 인증 DB나 회원·세션 테이블을 복제하지 않는다.

동기화는 `prod.env`의 DB 자격증명을 일회성 컨테이너에만 전달하고 TLS를 검증한다. `SET SESSION TRANSACTION READ ONLY`와 실제 읽기 전용 상태 확인 후 공개 공고를 로컬 SQLite로 가져온다. 상시 AI 컨테이너에는 중앙 DB 자격증명을 전달하지 않는다. 이 작업은 신규 공고 크롤링·공유 DB 게시·예약 실행을 설정하는 명령이 아니다.

종료 코드와 출력의 테이블별 동기화 건수·`local_postings`를 확인하고, 외부 공고 목록·상세 API와 실제 화면에서도 자료를 확인한다. 0건을 임의로 성공 자료 공급으로 보고하지 않는다. 실제 수행 시점·결과는 [검증 기록](verification.md)에 남긴다.

### 명시 승인된 개발 공고 SQLite·공개 자료 전체 반영

2026-11-17 사용자는 개발 공고·분석 SQLite까지 운영으로 옮기도록 명시 승인했다.
`collector_promotion.py`는 이 경우에만 별도로 실행한다. MySQL·개인 첨부 승격이나
공유 MySQL의 `collector_*`를 읽는 위 `pull-public-data.sh`와 실행 범위가 다르다.
일반 배포에 자동으로 연결하지 않는다.

```bash
sudo python3 infra/deploy/collector_promotion.py \
  --replace-prod-from-dev \
  --source-revision <현재-개발-배포-40자리-SHA> \
  --target-revision <현재-운영-배포-40자리-SHA>
```

- 실제 배포 SHA, Docker 전용 볼륨·컨테이너 소유 라벨, 모델 파일·내부 링크 동일성과
  백업·복원 시험을 함께 보존할 공간을 먼저 확인한다. 수집·상태 점검 작업이 실행 중이면 중단한다.
- 전역 배포 잠금을 잡고 원래 활성 수집 타이머와 양 환경 웹·AI를 잠시 멈춘다.
  SQLite 쓰기 잠금 후 backup API로 WAL을 포함한 두 환경 DB를 보관한다.
- `jobs.db` 전체와 존재하는 `image_cache`, `company_logos`, `posting_images`,
  `recommend_central_facts.json`, `.application-links-revision`을 함께 반영한다.
  `models`는 동일성을 검증해 유지하고 `collector_operations`의 소유·잠금·실행 상태는 복제하지 않는다.
- 원본·기존 운영을 각각 독립 경로에 복원하고 SQLite `integrity_check`, 전체 스키마·행·BLOB의
  논리 SQL SHA-256, 공개 파일별 해시를 비교한다. 공개 자료의 심볼릭 링크·특수 파일은 거부한다.
- 운영의 기존 자료를 보호 경로로 옮겨 보관한 뒤 준비 자료를 설치한다. 공개 전에 운영 전체 내용과
  개발 원본이 같은 스냅샷인지 확인하고, 기존 컨테이너를 재개해 release·health를 검증한다.
  실패하면 기존 운영 DB·공개 파일을 함께 복구하고 실패한 새 자료도 보존한다.
- journal과 백업·복원 사본은 `/var/lib/jobis/prod/collector-promotions/<실행>/`에 둔다.
  `recovery_failed` 또는 `resume_failed` 기록은 후속 실행을 차단한다. DB·파일·타이머 상태를
  확인하지 않고 기록을 지워서 통과시키지 않는다.

재개 후 로고·공고 갱신 작업자가 다시 쓰므로 영구 동기화나 재개 이후 파일 해시의 고정을 뜻하지 않는다.
백업과 원문은 서버 보호 경로에 보관하고 집계·해시·상태만 작업 기록에 남긴다.
합성 회귀는 `python3 -m unittest discover -s infra/deploy -p 'test_collector_promotion.py'`,
실제 실행 근거는 [EXP-0199](../records/experiments/0199-collector-sqlite-production-promotion.md)를 따른다.

## 실패와 이미지 롤백

| 증상                              | 조치                                                                                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| GitLab 웹훅 전달 실패             | Recent events의 HTTP 상태, URL·secret·SSL·방화벽 확인                                                                                      |
| 이벤트 성공인데 job 없음          | branch filter, 두 브랜치의 Jenkinsfile, GitLab API/checkout 자격증명·scan 로그 확인                                                        |
| checkout 성공 후 status API 403   | gitlab-api의 프로젝트 역할·scope를 확인. 보호 브랜치 상태 보고에는 별도 Maintainer API 토큰을 사용하며 checkout 토큰·직접 push 차단은 유지 |
| 의존성·시험·이미지 빌드 실패      | 해당 단계 로그에서 원인 수정. 실패한 커밋을 배포 성공으로 처리하지 않음                                                                    |
| DB 백업 실패                      | 제공 DB 접근·TLS·스키마·계정 권한 확인. 백업 실패를 무시해 배포하지 않음                                                                   |
| 신규 컨테이너 또는 상태 확인 실패 | 개발은 이전 이미지 복원. 운영 DB 교체 후 실패는 교체 직전 DB 백업과 이전 이미지 복원을 함께 시도하고 실패로 종료. 복원 결과도 확인 |
| 최초 배포 실패                    | 실패한 컨테이너를 멈추고 볼륨 보존. 원인 수정 후 다시 배포                                                                                 |
| 이전 이미지 복원 실패             | DB 스키마 호환·서비스 로그 확인, 운영자 판단 필요                                                                                          |

명시적으로 이전 정상 이미지로 복구할 때:

```bash
bash infra/deploy/rollback.sh dev
```

운영은 `prod`를 사용한다. 롤백 후 현재 SHA·API 상태·중요 사용자 흐름을 다시 확인한다. 수정 전 커밋으로 돌아가더라도 DB migration은 이미 적용됐을 수 있다. 이미지 롤백은 SQL을 자동 되돌리지 않으며, 별도 환경 파일의 현재 값도 이전 값으로 자동 복구하지 않는다.

같은 SHA의 재배포는 같은 버전 경로를 사용한다. 이미지·외부 설정을 직접 바꿔 같은 SHA에 다른 동작을 붙이지 말고, 변경을 새 커밋으로 남긴다.

## DB·파일 보존과 복구

배포 스크립트는 Flyway 전에 해당 환경 MySQL의 스키마를 `mysqldump --single-transaction`으로 백업하고 gzip 무결성을 검사한다. 개발은 전용 Docker 네트워크·자체 CA, 운영은 외부 Azure MySQL·시스템 CA로 `VERIFY_IDENTITY`를 적용한다. 파일명은 나노초 단위 UTC 시각·SHA를 포함하며 기존 파일은 덮어쓰지 않는다. 서버 밖의 독립 백업과 실제 복원 시험을 대신하지 않는다. DB 스키마 변경은 이전 버전의 코드와 함께 동작할 수 있게 확장 후 전환하는 방식을 기본으로 한다.

### 기존 운영 스키마의 최초 Flyway 적용

2026-10-22 초기 읽기 확인에서 운영 스키마에는 `collector_*` 테이블 17개가 있고 `flyway_schema_history`, `app_member`, `member_credential`, `member_session`은 없었다. 이 스키마는 비어 있지 않으므로 최초 API 연결 때 다음 순서를 적용한다. 실제 적용 여부는 검증 기록을 확인한다.

1. 운영 스키마·기존 테이블을 다시 대조하고 전체 백업을 저장·검증한다.
2. 초기화에 한해서 `SPRING_FLYWAY_BASELINE_ON_MIGRATE=true`, `SPRING_FLYWAY_BASELINE_VERSION=0`을 사용한다.
3. `V1__create_auth_tables.sql`이 실제 적용돼 인증 테이블 3개와 이력 테이블이 생성됐는지, 기존 수집기 테이블이 유지됐는지 확인한다.
4. 초기 이력을 만든 후 baseline 자동 허용을 끄고 이후에는 일반 버전 마이그레이션만 실행한다.

최초 운영 배포에서 baseline 0·V1 성공과 인증 테이블 3개를 확인했다. 사전 dump의 `collector_*` 17개 테이블 이름과 공고 17,635건은 유지됐다. 이후 `prod.env`의 일회성 baseline 설정 두 키만 제거하고 API만 재생성해 healthy·런타임 키 제거를 확인했으며 웹·AI 컨테이너는 유지했다. 이 초기화 설정을 다음 배포에서 다시 추가하지 않는다.

baseline version의 기본값 1을 사용하면 V1을 건너뛰므로 사용하지 않는다. 이미 테이블이 있는 상황에서 V1 SQL을 수동으로 일부 실행하거나 성공 이력을 임의 입력하지 않는다. [Flyway baseline-on-migrate](https://documentation.red-gate.com/flyway/reference/configuration/flyway-namespace/flyway-baseline-on-migrate-setting), [baseline version](https://documentation.red-gate.com/flyway/reference/configuration/flyway-namespace/flyway-baseline-version-setting)

### 복구와 볼륨 보존

이력 첨부는 환경별 `jobis-dev_career-files` / `jobis-prod_career-files` 외부 볼륨을 API에만 연결한다. 개발 배포 전 API 쓰기를 멈추고 SQL·암호문 쌍 백업과 임시 볼륨 복원 시험을 수행한다. 암호화 키·호스트 Nginx 적용·독립 백업·운영 DB 복제 차단은 [이력 첨부 저장·복구](career-attachments-storage.md)를 따른다.

DB를 실제 복원해야 하면 서비스 쓰기를 중단하고 최신 상태도 별도 보존한 뒤, 대상 환경·백업 시각·복구로 사라질 변경을 확인한다. 백업을 별도 시험 스키마에 복원하고 테이블·건수·로그인 등 실제 흐름을 검증한 후 운영 복원을 결정한다. 운영 스키마를 자동 삭제·덮어쓰는 명령을 정기 배포에 넣지 않는다.

Docker named volume은 컨테이너 교체와 분리해 보존한다. 운영 명령에 `docker compose down -v`, `docker volume prune`을 사용하지 않는다. SQLite는 쓰기를 멈추거나 SQLite backup API로 일관된 사본을 만들고 이미지·첨부와 함께 보관한다. 새 서비스의 개인 파일 저장소가 추가되면 그 볼륨·복원 절차도 이 문서에 추가한다.

## 정기 운영

### 이미지·앱 파일 보관과 디스크 점검

개발 빌드 전과 앱 게시 후 `python3 infra/deploy/retention.py --apply --revision <현재 소스 SHA>`를 실행한다([ADR-0175](../adr/0175-ci-artifact-retention.md)). 기본 실행은 삭제 없는 계획 출력이며 수동 정리 전에도 먼저 계획을 확인한다.

- 개발·운영 `current`·`previous`의 이미지 ID와 보존 태그, 모든 컨테이너의 이미지, 현재 빌드 SHA를 보호한다. 이보다 오래된 배포 기록은 남아 있어도 이미지가 정리되면 즉시 롤백할 수 없다.
- 앱은 공개 `current`·`previous`와 최근 3개 버전, 연결된 비공개 결과, 현재·직전 배포 SHA의 비공개 결과를 보호한다. 버전 예약 원장은 보존한다. 게시 HTTP 확인 실패 시 공개 current와 previous를 복원한다.
- 배포→앱 빌드→게시 잠금을 얻고 보호 이미지·앱 해시를 전후 검사한다. 기록 누락·경로 이탈·심볼릭 링크·잠금 경합 시 중단한다. 알려진 jobis SHA 태그와 앱 디렉터리만 정리하며 DB·볼륨·백업·개인 자료는 건드리지 않는다.
- 빌드 캐시는 10GB를 목표로 정리한다. 정리 실패나 가용 20GiB 미만은 이미지 빌드 전에 실패로 보고하며, 앱 묶음 생성 직전에도 8GiB를 확인한다. 오류를 숨겨 빌드를 계속하지 않는다.

`--report <파일>`로 보호 SHA·이미지 ID·앱 해시·정리 후보와 전후 가용 바이트를 저장할 수 있다. 기본 루트는 배포 상태·PC 앱 상태·공개 앱 폴더이며 환경 변수 추가 없이 `--keep-apps`(최소 2), `--min-free-gib`로 수동 실행의 보관·공간 기준을 지정한다. 실행·롤백 대상이 없거나 손상됐다고 광범위한 prune으로 우회하지 않는다. 예전 모든 버전을 계속 실행 가능하게 보관하는 정책은 적용하지 않는다.

- 인증서: `certbot renew --dry-run`을 시험하고 갱신 timer·Nginx reload 결과를 확인한다.
- 재시작: Docker·Jenkins·Nginx·agent의 자동 시작과 컨테이너 restart 정책을 확인한다. 실제 재부팅 시험 여부는 검증 기록에 구분한다.
- 디스크: `df -h`, Docker 사용량, Jenkins workspace·오래된 빌드·백업을 점검한다. 현재·이전 정상 이미지와 복구에 필요한 백업은 보존한다.
- 자격증명: GitLab 토큰 만료 전 새 자격증명을 등록하고 checkout·branch scan·status 보고를 확인한 뒤 이전 토큰을 폐기한다.
- 종료: EC2 삭제 전에 DB 복구 가능한 백업·파일·Jenkins 설정·운영 기록을 승인된 팀 저장소에 보관한다. 비밀은 비밀 저장소로 별도 전달한다.
