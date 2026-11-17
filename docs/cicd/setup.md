# 구성 및 설치

실제 설치 시점·버전·접속 검증은 [검증 기록](verification.md)에 남긴다. 아래 순서는 새 서버 재구성 시에도 적용하며 기존 서비스·비밀·데이터를 확인한 뒤 실행한다.

## 1. 준비 및 접근

- 제공 서버: `k15b103.p.ssafy.io`, SSH 사용자 `ubuntu`.
- 제공 키는 작업자의 안전한 로컬 경로에 보관하고 Git·이미지에 넣지 않는다.
- GitLab 프로젝트: <https://lab.ssafy.com/s15-final/S15P31B103>.
- GitLab의 브랜치 보호·웹훅·접근 토큰 관리 권한, 제공 Azure MySQL의 운영 스키마 계정, EC2 개발 전용 DB의 분리된 계정을 준비한다.
- EC2 제공 기간은 프로젝트 종료까지이고 종료 후 7일 이내 삭제 예정이라는 안내를 받았다. 종료 전에 보존해야 할 자료를 서버 밖으로 내보낸다.

Windows PowerShell 접속 예시:

```powershell
ssh -i C:/Users/SSAFY/Downloads/K15B103T.pem ubuntu@k15b103.p.ssafy.io
```

기존 SSH 세션을 유지하면서 두 번째 세션에서 접속을 확인한다. `/home`·시스템 디렉터리 권한, SSH 공개 키, SSH `22` 허용 규칙을 임의 변경하지 않는다.

## 2. 서버 기본 구성

1. Ubuntu 보안 업데이트를 적용하고 재부팅 필요 여부를 확인한다. 재부팅 후 다시 SSH에 접속한다.
2. Docker 공식 APT 저장소의 Engine·CLI·Buildx·Compose plugin을 설치한다.
3. Jenkins 지원 Java와 Jenkins LTS, 호스트 Nginx·TLS 인증서 도구를 준비한다.
4. Jenkins는 `127.0.0.1:18880`에 바인딩한다. 컨트롤러 executor는 0으로 하고 별도 빌드 사용자/agent의 `jobis-build` label과 executor 1을 설정한다.
5. Docker 제어 권한은 신뢰한 빌드 agent에만 부여한다. Docker socket 접근은 호스트 관리자급 영향을 가지며 단순 사용자 분리만으로 강한 샌드박스가 생기지 않는다.
6. Docker 로그 회전과 서비스 자동 시작을 설정한다. 빌드 캐시·이미지 정리는 현재 배포와 롤백 이미지를 보존하도록 한다.

확인 명령:

```bash
sudo ufw status verbose
sudo ss -ltnp
docker version
docker compose version
java -version
sudo systemctl status docker nginx jenkins --no-pager
```

배포 서비스 내부 포트는 웹 `24480`, Spring `24481`, FastAPI `24482`다. 외부에서는 호스트 Nginx를 거친다. 컨테이너 포트를 `0.0.0.0`에 직접 publish하면 UFW 규칙을 우회할 수 있으므로 웹 연결도 loopback에만 publish한다.

## 3. TLS와 방화벽

| 포트                      | 용도                       | 공개 범위                           |
| ------------------------- | -------------------------- | ----------------------------------- |
| `22/tcp`                  | 제공 키 SSH                | 기존 허용 유지                      |
| `80/tcp`                  | HTTP-01 인증서 발급·갱신   | ACME challenge만 제공하도록 구성    |
| `18443/tcp`               | 운영 HTTPS                 | 서비스 접근                         |
| `28443/tcp`               | 개발 HTTPS                 | 개발 환경 접근                      |
| `38443/tcp`               | Jenkins HTTPS·GitLab 웹훅  | Jenkins 인증 적용, 웹훅 secret 검증 |
| `18880`, `18080`, `28080` | Jenkins·환경별 웹 upstream | loopback만 바인딩                   |
| `24481`, `24482`          | API·AI 서비스              | Docker 네트워크 내부                |

UFW는 활성 상태를 유지하고 필요한 허용 규칙만 추가한다. `ufw reset`·`disable`로 기존 보호를 해제하지 않는다. 인증서는 `k15b103.p.ssafy.io` 호스트명에 대해 발급하며 포트별 인증서를 따로 만들지 않는다. 인증서 갱신 후 `nginx -t`가 성공하면 reload한다. HTTP-01 검증은 서비스 HTTPS 포트가 아니라 `80`을 사용한다.

Nginx는 환경별 upstream으로 전달하고 원래 Host와 요청 scheme을 전달한다. `/api/v1/auth/...`는 Spring, 공고·이미지 API는 FastAPI, 나머지는 정적 화면으로 라우팅한다. FastAPI가 반환하는 절대 이미지 경로도 같은 origin에서 처리해야 한다.

## 4. 서버 비밀과 환경 분리

제공 DB를 읽기 방식으로 확인한 결과는 MySQL `8.0.46-azure`, TLS cipher `TLS_AES_256_GCM_SHA384`, 팀 스키마 `s15p31b103` 1개·기존 테이블 17개다. 제공 계정에는 전역 `USAGE`와 이 스키마의 `ALL PRIVILEGES`만 있으며 추가 개발 스키마·계정을 만들 권한은 없다. 확인 과정에서 DB 쓰기는 수행하지 않았다.

사용자가 개발 DB를 제공 EC2 내부에 별도로 두는 예외를 승인했다([ADR-0016](../adr/0016-ec2-development-mysql.md)). 운영 DB는 Azure MySQL을 유지한다. 승인과 구현 준비를 실제 DB 초기화·연결 완료로 구분하며 실행 결과는 검증 기록에 남긴다.

### 개발 DB 초기 구성

`jobis-dev-db`는 앱 배포와 독립된 Compose 프로젝트다. MySQL 8.4의 DB·계정은 `jobis_dev`, 영속 볼륨은 `jobis-dev-db_mysql-data`, 네트워크는 `jobis-dev-database`다. 서버 호스트명·인증서 SAN은 `jobis-dev-mysql`, 내부 포트는 `24483`이며 호스트에 포트를 publish하지 않는다.

Docker Compose·OpenSSL·Java 21 keytool·Python 3·flock·jobis-builder 계정을 준비한 서버에서 저장소의 초기화 스크립트를 실행한다.

```bash
sudo bash infra/deploy/dev-db/bootstrap.sh
```

이 명령의 실제 성공 여부는 검증 기록을 확인한다. 초기화는 별도 CA·서버 인증서·PKCS12 truststore와 개발 DB 계정을 생성한다. 기존 `dev.env`가 있으면 다른 값으로 덮어쓰지 않고 같은 개발 DB 계약인지 확인해야 한다.

| 경로                                     | 용도·권한                                     |
| ---------------------------------------- | --------------------------------------------- |
| `/etc/jobis/dev-db/ca.crt`, `server.crt` | 개발 DB 공개 인증서                           |
| `/etc/jobis/dev-db/ca.key`               | CA 개인 키, root만 읽기                       |
| `/etc/jobis/dev-db/server.key`           | MySQL 서버 개인 키, DB 프로세스만 읽기        |
| `/etc/jobis/dev-db/ca-truststore.p12`    | API의 개발 CA 신뢰 저장소. 공개 인증서만 포함 |
| `/etc/jobis/dev-db/mysql.env`            | 개발 DB 초기 암호, root만 읽기                |
| `/etc/jobis/dev-db/compose.yml`          | 서버에 설치한 개발 DB Compose                 |
| `/etc/jobis/dev.env`                     | 개발 API 접속 정보, root·jobis-builder만 읽기 |

개발 API는 `SPRING_DATASOURCE_URL`로 `file:/app/certs/dev-mysql-ca.p12`를 신뢰하고 `VERIFY_IDENTITY`로 CA·호스트명을 검증한다. truststore의 `changeit`은 공개 CA 저장소의 무결성 암호이며 DB 비밀번호가 아니다. 백업 작업은 `MYSQL_DOCKER_NETWORK=jobis-dev-database`와 `MYSQL_SSL_CA_FILE=/etc/jobis/dev-db/ca.crt`로 같은 내부 경로·CA를 사용한다. 운영 API·백업은 Azure MySQL의 TLS 검증을 유지한다.

### API·AI 환경 파일

API 환경 파일은 `/etc/jobis/dev.env`, `/etc/jobis/prod.env`, AI 설정은 `/etc/jobis/dev-ai.env`, `/etc/jobis/prod-ai.env`에 둔다. AI 서비스에 중앙 개인 DB의 자격증명을 전달하지 않는다. 필요한 계정만 읽도록 제한하고 Docker raw env 형식인 `KEY=value`로 작성한다. 값을 따옴표로 감싸거나 shell `source`로 실행하지 않는다. 새 서버에는 `.env.example`의 키를 참고하되 개발용 기본 암호를 그대로 사용하지 않는다. 비밀 값을 출력하는 `docker inspect`·`compose config` 전체 결과를 로그나 문서에 붙이지 않는다.

| 설정                                        | 개발/운영 기준                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| MySQL host·port                             | 개발 jobis-dev-mysql:24483, 운영은 제공 Azure 연결 정보                 |
| MySQL schema·user                           | 환경별 분리, 상대 환경에 대한 쓰기 권한 없음                            |
| MySQL TLS                                   | 서버 인증서와 호스트명을 검증하는 설정                                  |
| `AUTH_SESSION_COOKIE_NAME`                  | Compose에서 `JOBIS_dev_SESSION` / `JOBIS_prod_SESSION`                  |
| `AUTH_CSRF_COOKIE_NAME`                     | Compose에서 `XSRF_dev_TOKEN` / `XSRF_prod_TOKEN`                        |
| `AUTH_COOKIE_SECURE`                        | 두 HTTPS 환경 모두 `true`                                               |
| `AUTH_ALLOWED_ORIGINS`, `AI_CORS_ORIGINS`   | 해당 환경의 scheme·host·port가 일치하는 origin                          |
| `GOOGLE_OAUTH_CLIENT_ID`                    | Google 웹 OAuth client ID. API 검증과 정적 웹 빌드에 같은 값 사용        |
| `GOOGLE_OAUTH_DESKTOP_CLIENT_ID`            | Google 데스크톱 앱 OAuth client ID. API 검증과 PC 앱 빌드에 같은 값 사용 |
| `GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET`        | Google 데스크톱 앱이 코드 교환에 요구하는 값. PC 앱 빌드에만 사용하며 다른 서버 인증에 재사용 금지 |
| `NEXT_PUBLIC_API_BASE_URL` 등 공개 API 주소 | 해당 환경 주소를 **웹 빌드 시점**에 입력                                |
| 공고 SQLite·이미지·캐시                     | 환경별 영속 경로, 배포 때 교체되는 이미지 밖에 저장                     |
| `FORWARDED_ALLOW_IPS`                       | 외부에 직접 노출하지 않는 AI 컨테이너에서 `*`, 프록시의 HTTPS 헤더 반영 |
| `COLLECTOR_PUBLISH`                         | 수집·공유 게시를 맡은 한 곳에서만 활성화                                |

`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_DESKTOP_CLIENT_ID`, `GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET`은 `/etc/jobis/dev.env`와 `/etc/jobis/prod.env`에 각각 설정한다. `ci.sh`가 웹 client ID를 API 실행 환경과 웹의 `NEXT_PUBLIC_GOOGLE_CLIENT_ID` 빌드 인자에 동일하게 사용하고, 개발 PC 앱 빌드는 데스크톱 client ID와 코드 교환 값을 패키지에 고정한다. 값이 없거나 형식이 올바르지 않으면 로그인이 빠진 빌드를 배포하지 않고 중단한다. 환경 파일의 기존 DB 자격증명 보호를 위해 파일 권한은 그대로 유지한다. 세부 절차는 [PC 앱 Google 로그인 설정](desktop-google-oauth.md)을 따른다.

같은 호스트의 다른 포트로도 쿠키가 전송될 수 있다. 다른 이름은 충돌을 줄이는 조치이며 개발과 운영 사이의 비밀 격리 수단이 아니다. 운영 개인 자료를 개발 환경에 복제하지 않고, 서로 신뢰하지 않는 환경에는 별도 호스트명을 사용하도록 확장한다. 공개 `collector_*` 공고만 일회성 읽기 작업으로 두 환경에 공급한다.

## 5. Jenkins와 GitLab

1. Jenkins 관리자 `jobis-admin`을 생성하고 익명 관리·조회·가입을 비활성화한다. `configure-jenkins.groovy`의 matrix authorization에서 이 계정에만 `ADMINISTER`를 부여한다. 실제 관리자 암호는 안전한 별도 경로로 인계한다.
2. Pipeline·Git·GitLab Branch Source·Matrix Authorization과 해당 의존 플러그인을 설치한다. 초기 설치 중 의존 플러그인 `bouncycastle-api`의 일시적인 다운로드 누락을 보완했으며, 플러그인 의존성 오류가 없는지 재시작 후 확인한다.
3. Jenkins System의 GitLab server URL에 `https://lab.ssafy.com`을 넣는다. 프로젝트 조회·상태 보고에 필요한 API 자격증명과 저장소 checkout 자격증명을 Credentials로 등록한다. 적용한 ID·scope·만료일은 실제 값 없이 검증 기록에 남긴다.
4. GitLab server configuration에 webhook secret을 설정하고 Jenkins root URL을 `https://k15b103.p.ssafy.io:38443/`로 지정한다.
5. Multibranch Pipeline에서 GitLab 프로젝트 `s15-final/S15P31B103`, branch discovery, 이름 필터 `^(master|develop)$`, script path `Jenkinsfile`을 설정한다. 두 브랜치 모두 Jenkinsfile이 있어야 child job이 생성된다.
6. GitLab 프로젝트 **Settings → Webhooks**에 다음 설정을 적용한다. 자동 webhook 관리와 수동 등록을 동시에 사용해 같은 URL을 중복 등록하지 않는다.

| GitLab 항목      | 값                                                     |
| ---------------- | ------------------------------------------------------ |
| URL              | `https://k15b103.p.ssafy.io:38443/gitlab-webhook/post` |
| Secret token     | Jenkins GitLab server의 secret과 동일                  |
| Trigger          | Push events                                            |
| SSL verification | 활성                                                   |

GitLab의 **Integrations → Jenkins**는 별도 GitLab 플러그인 방식의 설정이다. 이 구성에서는 GitLab Branch Source의 웹훅을 사용하므로 중복 빌드가 생기지 않게 별도 Integration을 추가하지 않는다.

7. GitLab에서 두 장기 브랜치를 보호하고 직접 push를 차단한다. 자체 리뷰·관련 검증을 완료한 MR로 변경을 반영한다. [ADR-0058](../adr/0058-optional-peer-approval.md)에 따라 팀원 승인 수를 병합 조건으로 강제하지 않는다. 보호 브랜치와 필수 CI 검사는 유지한다.
8. 최초 branch scan, GitLab webhook Test, 실제 변경 이벤트를 각각 확인한다. webhook 2xx만으로 빌드·배포 성공을 판단하지 않는다.

적용한 Jenkins 설정:

| 항목                         | 값                                                                                                         |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| GitLab server 이름           | `ssafy-gitlab`                                                                                             |
| GitLab API credential        | `gitlab-api` (Secret text), jobis-jenkins-status 프로젝트 토큰, Maintainer(40)·api                         |
| Git checkout credential      | `gitlab-checkout` (사용자명 `oauth2`), jobis-jenkins-cicd 프로젝트 토큰, Developer(30)·api/read_repository |
| webhook credential           | `gitlab-webhook` (Secret text)                                                                             |
| Multibranch job              | `jobis`                                                                                                    |
| 빌드 agent                   | `jobis-builder`, label `jobis-build`, executor 1, WebSocket 연결                                           |
| agent 작업 경로              | `/var/lib/jobis-builder`                                                                                   |
| GitLab 프로젝트 / webhook ID | `1457101` / `843793`                                                                                       |
| 최초 MR 검증 job             | `jobis-cicd-validation`: feature 브랜치의 dev·prod 이미지 검사만 수행, DB·배포 변경 없음                   |

설정 재현 소스는 `infra/jenkins/configure-jenkins.groovy`, `jobis-builder.service`, `configure-validation-job.groovy`다. 최초 검증 job은 `feature/jenkins-cicd`를 push한 후 실행하고, 초기 도입이 끝나면 비활성화한다. `jobis` branch scan이 성공해도 보호 브랜치에 Jenkinsfile을 반영하기 전에는 deploy child job이 없는 것이 정상이다.

현재 `jobis`의 develop·master child job이 실제 배포를 수행하며, 최초 검증을 마친 `jobis-cicd-validation`은 비활성화했다.

최초 Developer 토큰은 checkout에 성공했지만 보호 브랜치의 commit status API에서 403이 발생했다. 이를 확인한 뒤 API용 프로젝트 토큰(ID `46570`, 사용자 `33812`)을 별도로 만들어 `gitlab-api`만 교체했다. checkout 토큰(ID `46563`)은 유지했다. 두 토큰의 만료일은 `2027-01-20`이며, 값을 재현 스크립트·Git·문서에 저장하지 않는다. 두 브랜치의 push `No one`·merge `Maintainer`·force push 비활성은 그대로 유지한다. 자격증명 교체 후에는 checkout뿐 아니라 실제 보호 브랜치의 `jenkinsci/branch` 상태 보고까지 확인한다.

## 6. 설치 후 확인

Mattermost 배포 결과 알림은 [알림 설정 및 검증](notifications.md)을 따른다. `mattermost` 플러그인과 `mattermost-webhook` Secret text credential을 준비한 뒤 해당 알림 코드가 포함된 `Jenkinsfile`을 개발·운영 브랜치에 반영한다.

### 운영자 인계 파일

Jenkins 관리자 계정은 `jobis-admin`이다. 관리자 암호는 작업자 Windows의 `%LOCALAPPDATA%\Jobis-CICD\jenkins-admin.clixml`에 PSCredential의 Windows DPAPI 암호화 형식으로 보관한다. 접속 메타데이터는 같은 폴더의 `jenkins-admin.meta.json`에 둔다. 해당 로컬 폴더·파일은 현재 사용자와 SYSTEM만 접근하도록 ACL을 제한한다. 암호화 파일은 해당 Windows 사용자·컴퓨터에서만 복호화할 수 있으므로 다른 운영자에게 파일만 복사하는 방식으로 인계하지 않는다.

2026-11-14 보안 수정 요청으로 2026-10-22의 프로젝트 평문 저장 예외를 폐기했다. 노출된 관리자 암호를 교체하고 세션 seed를 갱신했으며, 기존 암호의 HTTP 401과 새 암호의 HTTP 200을 확인했다. 당시 관리자 API 토큰은 0개였다. 저장소 사본은 제거하고 `.gitignore`, commit hook, CI에 자격 증명 파일 재등록 차단을 추가했다. 과거 Git 이력을 재작성하지 않았으므로 과거 값은 여전히 조회할 수 있으나 인증에는 사용할 수 없다. 다른 운영자 PC의 과거 사본도 갱신해야 한다. GitLab 토큰·DB 비밀번호·SSH 키와 실제 비밀 값은 채팅·빌드 로그·Git에 출력하지 않는다.

초기 설정용 raw secret 중복 사본·임시 helper는 작업 종료 시 제거하되, Jenkins가 암호화 저장한 Credentials·서버 런타임 환경 파일·agent secret은 정상 운영에 필요하므로 유지한다. 인계 파일을 다른 사람에게 전달할 때는 팀이 승인한 비밀 전달 수단을 사용하고, 토큰 만료 전에 교체·접근 검증을 수행한다.

먼저 개발 환경에서 DB TLS 연결·마이그레이션·로그인/로그아웃·세션·공고 조회를 확인한다. 운영 환경은 별도 스키마와 볼륨으로 배포하고 동일 확인을 수행한다. Jenkins가 실제 checkout한 SHA와 배포 이미지 SHA를 대조한다.

## 공식 근거

- [Jenkins Linux 설치](https://www.jenkins.io/doc/book/installing/linux/), [controller isolation](https://www.jenkins.io/doc/book/security/controller-isolation/)
- [GitLab Branch Source](https://plugins.jenkins.io/gitlab-branch-source/), [GitLab 웹훅](https://docs.gitlab.com/user/project/integrations/webhooks/)
- [Docker Ubuntu 설치](https://docs.docker.com/engine/install/ubuntu/), [Docker 방화벽](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [Let's Encrypt challenge 종류](https://letsencrypt.org/docs/challenge-types/)

## 분리된 개발 후속 검증 job (ADR-0178)

CI/CD 네 가지 개선 MR을 병합하기 전에 관리자가 `infra/jenkins/configure-post-deploy.groovy`를 Script Console에서 실행해 `jobis-post-deploy`를 등록한다. 이 등록은 job 실행을 예약하지 않으며 기존 jobis-build의 executor1을 유지한다. 새 설치도 main multibranch scan 전에 이 job부터 등록한다. 실제 기능 소스는 보호 develop의 `Jenkinsfile.verify`를 읽으므로 반영 전 수동 실행하지 않는다.

main job이 pending SHA를 기록하고 매개변수 없는 비동기 예약을 합친다. 후속 job은 해당 SHA를 develop 조상·공개 웹과 대조한다. `/var/lib/jobis/ci-verification`와 기존 앱 상태 폴더는 동일 CI 사용자만 쓰며 검증/입력 기록은 원자적으로 바꾼다. 새 Jenkins Credentials나 런타임 환경 변수는 추가하지 않는다. GitLab 상태 보고에는 기존 gitlab-api를 쓰고 응답 실패 시 실제 Jenkins 검사 결과를 확인한다.

이번416 구현·MR 요청에서는 등록 스크립트 실행, job 예약, 서버 설정 변경, 병합·개발/운영 배포를 수행하지 않는다. 관리자 등록·사용자 병합 뒤 실제 예약/중단/게시와 전체 소요 시간을 확인해야 한다.
