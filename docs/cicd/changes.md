# CI/CD 변경 기록

## 요청과 기준

2026-10-22 사용자가 제공 EC2에서 Jenkins 설치부터 GitLab 연동, `develop`·`master`의 자동 CI/CD·배포와 `docs/cicd` 문서화를 요청했다. 시작 커밋은 `master`의 `e857f8a`이며 작업 브랜치는 `feature/jenkins-cicd`다. 시작 시 원격 `develop`, Jenkinsfile, 서비스 배포 Dockerfile이 없었다.

이번 요청은 CI/CD에 필요한 공용 설정·서비스 배포 설정·인증 쿠키·DB TLS·문서의 담당 경로 예외를 포함한다. 기능 화면·AI 모델·runner의 신규 구현은 범위에 추가하지 않는다. 실제 원격 반영·시험 결과는 [검증 기록](verification.md)과 분리해 기록한다.

## 저장소 변경

| 파일/경로                                                                            | 변경 이유와 동작                                                                                 |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `Jenkinsfile`                                                                        | 브랜치 검사, 개발/운영 선택, checkout → 시험·빌드 → 백업·배포 순서                               |
| `.dockerignore`, `apps/web/Dockerfile`                                               | 웹 소스·잠금 파일로 검사·정적 빌드, 환경별 공개 origin과 release SHA 주입, 비밀·로컬 산출물 제외 |
| `services/api/Dockerfile`, `.dockerignore`                                           | Java 21·Maven 검사와 비루트 API 런타임 이미지                                                    |
| `services/ai/Dockerfile`, `.dockerignore`                                            | frozen uv·pytest 검사와 비루트 FastAPI 런타임, 데이터 영속 경로                                  |
| `infra/deploy/compose.yml`, `nginx-web.conf`                                         | 환경별 프로젝트·영속 데이터, loopback 웹 공개, API·공고·이미지 라우팅                            |
| `infra/deploy/compose.dev.yml`, `dev-db/bootstrap.sh`, `dev-db/compose.yml`          | 개발 전용 DB·자체 CA·truststore·별도 네트워크·영속 볼륨, 앱과 독립된 DB 초기화                   |
| `infra/deploy/ci.sh`                                                                 | Docker 안에서 서비스 검사·빌드, 커밋 SHA 태그                                                    |
| `infra/deploy/deploy.sh`, `lib.sh`                                                   | 환경 확인·서버 잠금·상태 확인·current/previous 이력·실패 복원, 실제 image ID로 릴리스 고정       |
| `infra/deploy/backup.sh`, `rollback.sh`                                              | 제공 MySQL TLS 백업, 이전 이미지 복원. DB 자동 복원 없음                                         |
| `infra/deploy/test-deploy.sh`                                                        | 배포 스크립트의 실패·복구 조건 검사                                                              |
| `infra/jenkins/bootstrap-host.sh`                                                    | SSH/UFW를 유지하는 Ubuntu 24.04 호스트 설치, Jenkins loopback·서비스 계정 준비                   |
| `infra/jenkins/01-security.groovy`, `configure-jenkins.groovy`, `install-plugins.sh` | Jenkins 초기 보안·자격증명·GitLab Branch Source·Multibranch 설정을 재현하는 서버 스크립트        |
| `infra/jenkins/jobis-builder.service`                                                | 분리된 빌드 agent를 systemd·WebSocket으로 실행                                                   |
| `infra/jenkins/configure-validation-job.groovy`                                      | 최초 feature MR의 개발·운영 이미지를 실제 Jenkins agent에서 검사하는 배포 없는 job               |
| `infra/jenkins/nginx-acme.conf`, `nginx-https.conf`, `certbot-reload-nginx.sh`       | 인증서 challenge·HTTPS upstream·갱신 후 Nginx reload                                             |
| API 인증 설정·관련 테스트                                                            | 환경별 CSRF 쿠키 이름을 설정해 세션 쿠키와 함께 개발/운영 충돌 방지                              |
| API datasource 설정                                                                  | 제공 DB TLS 인증서·호스트 검증, 로컬 개발용 모드는 명시적 분리                                   |
| `.env.example`                                                                       | 새 CSRF·TLS·배포·공개 빌드 설정 키와 비밀 저장 위치 안내                                         |
| `AGENTS.md`, Git/AI 워크플로, MR 템플릿, Claude 지침                                 | 일반 작업 develop MR·운영 master MR 전환, 승인·직접 push 금지 유지                               |
| README·기술 스택·시스템 설계·요구사항의 현재 인프라 표기                             | Jenkins 선택·EC2 배정 확인·문서 진입점 일치                                                      |
| 역할 분담 문서                                                                       | Jenkinsfile·docs/cicd 소유 경로, 이번 일괄 변경의 명시적 예외                                    |
| ADR-0015·0016·ADR 목록·이전 ADR 상태 줄                                              | Jenkins·두 환경·EC2 개발 DB 결정, 이전 CI·개발 DB 배치 결정의 부분 대체 기록                     |
| `docs/cicd/**`                                                                       | 설정·운영·복구·변경·검증 인계                                                                    |

정확한 파일 목록은 최종 MR diff와 대조한다. Dockerfile이나 테스트 파일을 작성한 것과 해당 테스트를 실행한 것은 다르므로 실행 결과는 검증 기록에서 확인한다.

최초 전환은 `feature/jenkins-cicd` → `develop` MR → 개발 배포 검증 → `develop` → `master` MR 순서로 진행한다.

## 원격 변경

| 영역             | 확인된 변경                                                                                                                                        | 남은 확인                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| EC2 패키지       | Docker 29.9.2·Compose 5.6.1·Jenkins 2.580.1·Java 21·Nginx 1.24.0·certbot. 재부팅 후 kernel 7.0.0-1012-aws·서비스 자동 시작 확인                    | 개발/운영 앱 배포 후 복구 검증                    |
| Jenkins 서비스   | loopback18880·관리자 matrix 권한·익명 조회 차단·executor0. 필수 플러그인 active 검증 및 CLI 통과, validation #1 SUCCESS                            | 최신 master·개발 DB 구성 통합 후 최종 CI          |
| 빌드 계정        | jobis-builder WebSocket·label jobis-build·executor1. 검증 #1 개발/운영 런타임 이미지 빌드 성공                                                     | 최종 통합 커밋 CI·실제 배포                       |
| GitLab develop   | `e857f8a`에서 생성, 직접 push 불가·Maintainer 병합 보호                                                                                            | Jenkinsfile 반영·개발 배포                        |
| GitLab 자격증명  | 프로젝트 토큰·Jenkins Credentials 3종 등록, branch scan과 검증 #1의 feature checkout 성공                                                          | 최초 운영 CI/CD 성공·토큰 갱신 관리               |
| GitLab master    | master·develop 모두 직접 push No one, merge Maintainer, force push false 확인                                                                      | 승인한 CI/CD MR 반영                              |
| TLS·웹훅         | Jenkins HTTPS·certbot renew dry-run 성공. webhook 843793의 Test event 14639502 HTTP 200. UFW 22 유지·80/18443/28443/38443 허용                     | 개발/운영 실제 응답·보호 브랜치 push 후 자동 배포 |
| 운영 Azure MySQL | TLS 실제 백업, 별도 임시 API 컨테이너 JDBC VERIFY_IDENTITY·health UP 확인 후 컨테이너 삭제. Flyway 비활성·DDL none, 기존 collector_*17개 변화 없음 | baseline0·V1 실제 적용·복원 시험                  |
| EC2 개발 MySQL   | jobis-dev-db bootstrap 실제 성공·healthy. MySQL8.4·내부24483·TLS/비밀 생성·host publish 없음                                                       | 실제 개발 API JDBC·Flyway·인증 검증               |

토큰·암호·PEM·DB 비밀번호 실제 값은 저장소와 문서에 포함하지 않는다. 로컬 인계 파일의 제한된 보관과 Jenkins Credentials 등록은 운영자가 확인한다.
