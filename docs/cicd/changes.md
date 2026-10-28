# CI/CD 변경 기록

2026-10-27 현재 팀원 승인 의무는 [ADR-0058](../adr/0058-optional-peer-approval.md)로 폐지했다. 아래 승인 관련 문구는 당시 결정·수행 이력이며 현재의 필수 승인 규칙이 아니다.

## 2026-10-22 DB 데이터 자동 반영 추가

사용자가 최초 운영→개발 복사 후 master 배포마다 개발 DB로 운영 전체를 교체하도록 승인했다. `database_snapshot.py`는 전체 스냅샷·버전별 복원 시험·해시 대조, `promote-database.py`는 앱 중단·대상 백업·전체 교체·실패 복구·중복 실행 차단을 담당한다. `deploy.sh`의 운영 분기를 연결하고 CI에 18개 시험을 추가했다. 신규 자격증명·유료 자원·서비스 기능은 추가하지 않았다. [동작·제약·실제 최초 복사 검증](database-promotion.md), [ADR-0018](../adr/0018-database-snapshot-promotion.md)을 확인한다.

## 요청과 기준

2026-10-22 사용자가 제공 EC2에서 Jenkins 설치부터 GitLab 연동, `develop`·`master`의 자동 CI/CD·배포와 `docs/cicd` 문서화를 요청했다. 시작 커밋은 `master`의 `e857f8a`이며 작업 브랜치는 `feature/jenkins-cicd`다. 시작 시 원격 `develop`, Jenkinsfile, 서비스 배포 Dockerfile이 없었다.

이번 요청은 CI/CD에 필요한 공용 설정·서비스 배포 설정·인증 쿠키·DB TLS·문서의 담당 경로 예외를 포함한다. 기능 화면·AI 모델·runner의 신규 구현은 범위에 추가하지 않는다. 실제 원격 반영·시험 결과는 [검증 기록](verification.md)과 분리해 기록한다.

사용자는 이후 “이번 초기 설정은 내가 승인하니 개발·운영 병합과 배포까지 진행”이라고 명시 승인했다. 이번 초기 도입의 병합·배포에만 적용하는 예외이며, 일반 작업의 팀원 1명 승인·직접 push 금지 규칙을 변경하지 않는다. AI 자체 리뷰를 팀원 승인으로 기록하지 않는다.

## 저장소 변경

| 파일/경로                                                                            | 변경 이유와 동작                                                                                                           |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `Jenkinsfile`                                                                        | 브랜치 검사, 개발/운영 선택, checkout → 시험·빌드 → 백업·배포 순서                                                         |
| `.dockerignore`, `apps/web/Dockerfile`                                               | 웹 소스·잠금 파일로 검사·정적 빌드, 환경별 공개 origin과 release SHA 주입, 비밀·로컬 산출물 제외                           |
| `services/api/Dockerfile`, `.dockerignore`                                           | Java 21·Maven 검사와 비루트 API 런타임 이미지                                                                              |
| `services/ai/Dockerfile`, `.dockerignore`                                            | frozen uv·pytest 검사와 비루트 FastAPI 런타임, 데이터 영속 경로                                                            |
| `infra/deploy/compose.yml`, `nginx-web.conf`                                         | 환경별 프로젝트·영속 데이터, loopback 웹 공개, API·공고·이미지 라우팅                                                      |
| `infra/deploy/compose.dev.yml`, `dev-db/bootstrap.sh`, `dev-db/compose.yml`          | 개발 전용 DB·자체 CA·truststore·별도 네트워크·영속 볼륨, 앱과 독립된 DB 초기화                                             |
| `infra/deploy/ci.sh`                                                                 | Docker 안에서 서비스 검사·빌드, 커밋 SHA 태그                                                                              |
| `infra/deploy/deploy.sh`, `lib.sh`                                                   | 환경 확인·서버 잠금·상태 확인·current/previous 이력·실패 복원, 실제 image ID로 릴리스 고정                                 |
| `infra/deploy/backup.sh`, `rollback.sh`                                              | 환경별 MySQL TLS 백업, 이전 이미지 복원. DB 자동 복원 없음                                                                 |
| `infra/deploy/test-deploy.sh`                                                        | 배포 스크립트의 실패·복구 조건 검사                                                                                        |
| `infra/deploy/pull-public-data.sh`                                                   | 배포된 AI image ID로 공개 collector 자료를 환경별 SQLite 볼륨에 동기화. 중앙 자격증명은 일회성 TLS·READ ONLY 작업에만 전달 |
| `infra/jenkins/bootstrap-host.sh`                                                    | SSH/UFW를 유지하는 Ubuntu 24.04 호스트 설치, Jenkins loopback·서비스 계정 준비                                             |
| `infra/jenkins/01-security.groovy`, `configure-jenkins.groovy`, `install-plugins.sh` | Jenkins 초기 보안·자격증명·GitLab Branch Source·Multibranch 설정을 재현하는 서버 스크립트                                  |
| `infra/jenkins/jobis-builder.service`                                                | 분리된 빌드 agent를 systemd·WebSocket으로 실행                                                                             |
| `infra/jenkins/configure-validation-job.groovy`                                      | 최초 feature MR의 개발·운영 이미지를 실제 Jenkins agent에서 검사하는 배포 없는 job                                         |
| `infra/jenkins/nginx-acme.conf`, `nginx-https.conf`, `certbot-reload-nginx.sh`       | 인증서 challenge·HTTPS upstream·갱신 후 Nginx reload                                                                       |
| API 인증 설정·관련 테스트                                                            | 환경별 CSRF 쿠키 이름을 설정해 세션 쿠키와 함께 개발/운영 충돌 방지                                                        |
| API datasource 설정                                                                  | 제공 DB TLS 인증서·호스트 검증, 로컬 개발용 모드는 명시적 분리                                                             |
| `.env.example`                                                                       | 새 CSRF·TLS·배포·공개 빌드 설정 키와 비밀 저장 위치 안내                                                                   |
| `AGENTS.md`, Git/AI 워크플로, MR 템플릿, Claude 지침                                 | 일반 작업 develop MR·운영 master MR 전환, 승인·직접 push 금지 유지                                                         |
| README·기술 스택·시스템 설계·요구사항의 현재 인프라 표기                             | Jenkins 선택·EC2 배정 확인·문서 진입점 일치                                                                                |
| 역할 분담 문서                                                                       | Jenkinsfile·docs/cicd 소유 경로, 이번 일괄 변경의 명시적 예외                                                              |
| ADR-0015·0016·ADR 목록·이전 ADR 상태 줄                                              | Jenkins·두 환경·EC2 개발 DB 결정, 이전 CI·개발 DB 배치 결정의 부분 대체 기록                                               |
| `docs/cicd/**`                                                                       | 설정·운영·복구·변경·검증 인계                                                                                              |

정확한 파일 목록은 최종 MR diff와 대조한다. Dockerfile이나 테스트 파일을 작성한 것과 해당 테스트를 실행한 것은 다르므로 실행 결과는 검증 기록에서 확인한다.

개발 환경에서 동일 SHA를 실제 재빌드할 때 Docker 29 containerd가 태그를 잃은 과거 manifest ID를 제거하는 문제가 확인됐다. 배포 라이브러리에 별도 `*-retained` 태그와 `/var/lib/jobis/images/`의 최초 기록을 추가해 같은 SHA의 최초 이미지를 유지하고, 배포·복원 전에 ID와 태그를 함께 검증하도록 보완했다. 실제 재배포 결과는 검증 기록에서 별도로 확인한다.

최초 전환은 `feature/jenkins-cicd` → `develop` MR → 개발 배포 검증 → `develop` → `master` MR 순서로 진행한다.

## 원격 변경

| 영역             | 확인된 변경                                                                                                                                                                                                        | 남은 확인                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| EC2 패키지       | Docker 29.9.2·Compose 5.6.1·Jenkins 2.580.1·Java 21·Nginx 1.24.0·certbot. 재부팅 후 kernel 7.0.0-1012-aws·서비스 자동 시작 확인                                                                                    | 개발/운영 앱 배포 후 복구 검증                                             |
| Jenkins 서비스   | loopback18880·관리자 matrix 권한·익명 조회 차단·executor0. 필수 플러그인 active·CLI 검증, validation #2·develop #3/#4·master #1 SUCCESS. 초기 validation job 비활성화                                              | 일반 MR로 후속 운영                                                        |
| 빌드 계정        | jobis-builder WebSocket·label jobis-build·executor1. 두 환경 실제 빌드·백업·배포 성공                                                                                                                              | 빌드 캐시·디스크 정기 점검                                                 |
| GitLab develop   | e857f8a에서 생성·보호 유지. MR !21 초기 배포·MR !22 이미지 보존 수정6c5296f. develop #3 자동 배포·#4 동일SHA 재배포 성공                                                                                           | 후속 변경은 develop MR                                                     |
| GitLab 자격증명  | checkout용 Developer 토큰 유지. 보호 브랜치 status403 해결을 위해 gitlab-api만 Maintainer 프로젝트 토큰으로 분리. running·success 상태 전송 확인                                                                   | 만료 전 갱신                                                               |
| GitLab master    | 직접 push No one·merge Maintainer·force false 유지. MR !23 운영 병합a466fb5 및 master #1 자동 배포 성공                                                                                                            | 후속 운영 반영은 develop→master MR                                         |
| TLS·웹훅         | certbot renew dry-run·실제 develop/master webhook HTTP200. 두 환경 외부 HTTPS·health·release·공고 API·Chrome 달력 표시 확인                                                                                        | 인증서 실제 갱신 시점 로그 점검                                            |
| 운영 Azure MySQL | TLS 백업·JDBC VERIFY_IDENTITY 확인. master #1에서 baseline0·V1 성공·인증3표 생성, 기존 collector_*17표 이름·공고17,635건 유지. prod.env baseline2키만 제거 후 API 재생성·healthy·키 제거 확인, 웹·AI 컨테이너 유지 | 공개 HTTPS 인증 최종 검증은 verification.md 참조. 운영 DB 실제 복원은 별도 |
| EC2 개발 MySQL   | JDBC VERIFY_IDENTITY·V1·실제 인증·hostname/평문 거부 통과. 실제 SQL 백업·scratch 복원4표/V1/회원0건·scratch 정리. 공개 HTTPS 인증 검증 통과                                                                        | 운영과 별도 상태 유지                                                      |

토큰·암호·PEM·DB 비밀번호 실제 값은 저장소와 문서에 포함하지 않는다. 로컬 인계 파일의 제한된 보관과 Jenkins Credentials 등록은 운영자가 확인한다.
