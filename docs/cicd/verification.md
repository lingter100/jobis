# CI/CD 검증 기록

- 기준일: 2026-10-22
- 작업 기준 커밋: `e857f8a` (`master`), 작업 브랜치 `feature/jenkins-cicd`
- 상태: 구축 진행 중. 이 문서에서 확인되지 않은 항목은 완료로 보고하지 않는다.

## 확인된 사실

| 대상              | 확인 내용                                                                                                           | 근거                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| 시작 저장소       | `master`와 `origin/master` 일치, 미커밋 변경 없음, 원격 develop 없음                                                | `git status`, `git fetch`, 원격 branch 확인 |
| EC2               | `k15b103.p.ssafy.io` Ubuntu 계정 SSH 접속                                                                           | 제공 PEM을 통한 키 인증. 비밀 값 출력 없음  |
| 초기 자원         | Ubuntu 24.04.4, 4 vCPU, 메모리 약 15 GiB, 루트 디스크 약 309 GiB                                                    | 원격 시스템·메모리·디스크 읽기              |
| 초기 방화벽       | UFW 활성, 기본 incoming deny, SSH 22만 허용                                                                         | 원격 `ufw status verbose`                   |
| 호스트 도구 설치  | Jenkins 2.580.1, Docker 29.9.2, Compose 5.6.1, Nginx 1.24.0, Java 21·certbot                                        | 공식 APT 설치와 원격 버전 확인              |
| Jenkins 기본 보안 | loopback 18880, 컨트롤러 executor 0, TCP agent 포트 비활성, matrix-auth에서 jobis-admin만 ADMINISTER·익명 조회 불가 | 원격 Jenkins 설정 확인                      |
| develop 생성      | GitLab 프로젝트 1457101, e857f8a 기준                                                                               | GitLab 생성·조회 결과                       |
| 프로젝트 토큰     | CI/CD 전용, Developer 권한, api/read_repository, 만료 2027-01-20                                                    | GitLab 생성 결과. 실제 값 미기록            |

## 서버 적용 경로

- UFW: 기존 SSH 22 유지, 80(ACME)·18443·28443·38443 허용. UFW 활성 유지.
- Nginx: `/etc/nginx/sites-available/jobis-acme`, `/etc/nginx/sites-available/jobis-https`와 sites-enabled 링크.
- 인증서: `/etc/letsencrypt/live/k15b103.p.ssafy.io/`의 인증서·개인 키. 개인 키 값은 기록하지 않음.
- 재현 소스: `infra/jenkins/bootstrap-host.sh`, Nginx·Jenkins·agent 설정 파일.

## 검증 상태

| 항목                            | 상태                          | 완료에 필요한 증거                                                                                                                                                                                                                                     |
| ------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 저장소 문서·쉘 정적 검사        | 통과                          | 문서 상대 링크 77개·새 CI/CD 문서/ADR Prettier·git diff --check, 배포 스크립트 bash -n·Compose config --quiet                                                                                                                                          |
| Jenkinsfile 문법                | 통과                          | Jenkins declarative-linter 검사 성공                                                                                                                                                                                                                   |
| 익명 접근·웹훅 인증             | 통과                          | Jenkins 익명 API 요청 403, 잘못된 webhook secret 요청 401 확인                                                                                                                                                                                         |
| 웹 lint·정적 빌드               | 최초 검증 통과                | Jenkins validation #1 SUCCESS, SHA 3b71604256bd0c983263ee73ec610641258b75fe. dev/prod lint·정적 웹·런타임 이미지 빌드 성공. 최신 master·개발 DB 변경 통합 후 재검사 필요                                                                               |
| API Maven 검사                  | 최초 검증 통과                | Jenkins validation #1에서 개발/운영 이미지 검사·API 9개 통과. 최신 통합 커밋 재검사와 실제 인증 흐름 검증은 별도                                                                                                                                       |
| AI pytest                       | 최초 검증 통과                | Jenkins validation #1에서 78 passed, 4 skipped 및 런타임 이미지 빌드 성공. skip은 통과로 집계하지 않음                                                                                                                                                 |
| 배포 실패·이미지 복원 시험      | 모의 시험 통과                | 최종 EC2 test-deploy.sh exit 0. 초기 배포·이력·환경/DB 분리·Compose/HTTP/백업 실패·수동 롤백·최초 실패 중단·태그 재빌드 후 image ID 유지·개발 overlay 분리/변경 방지·개발 백업 network/CA 전달·잘못된 CA 경로/형식 거부 검사. 실제 DB·서비스 변경 없음 |
| master·develop 보호             | 통과                          | 두 브랜치 push No one, merge Maintainer, force push false를 GitLab API에서 확인                                                                                                                                                                        |
| MR 승인·Jenkinsfile 원격 반영   | 미확인                        | 팀원 승인·MR 링크·병합 SHA                                                                                                                                                                                                                             |
| agent executor 1                | 통과                          | jobis-builder가 WebSocket으로 연결, label jobis-build·executor 1·작업 경로 /var/lib/jobis-builder 확인                                                                                                                                                 |
| GitLab API·checkout Credentials | scan·checkout 통과            | ssafy-gitlab의 Credentials 3종 등록, 실제 Jenkins 검증 #1의 feature 브랜치 checkout 성공                                                                                                                                                               |
| TLS 외부 접속                   | 부분 통과                     | Jenkins 38443 /login 외부 200·인증서 검증 성공, 인증서 만료 2027-01-20. 개발/운영 앱 응답은 미확인                                                                                                                                                     |
| 인증서 자동 갱신                | 시험 통과                     | certbot renew --dry-run 성공. 실제 자동 갱신 시점의 성공은 이후 운영 로그로 확인                                                                                                                                                                       |
| GitLab 웹훅                     | 전달 시험 통과                | 프로젝트 1457101, webhook 843793, Push만·SSL 검증 활성. Test event 14639502의 응답 HTTP 200                                                                                                                                                            |
| develop 자동 배포               | 미확인                        | GitLab 이벤트·Jenkins build URL·SHA·개발 release SHA                                                                                                                                                                                                   |
| master 자동 배포                | 미확인                        | GitLab 이벤트·Jenkins build URL·SHA·운영 release SHA                                                                                                                                                                                                   |
| 두 환경 격리                    | 개발 DB 기동 통과             | jobis-dev-db 실제 bootstrap·healthy 확인. MySQL 8.4·내부24483·TLS/비밀 생성·host publish 없음. 실제 개발 API JDBC·Flyway·인증 흐름 검증 중                                                                                                             |
| MySQL 연결·권한                 | 운영 읽기·JDBC 확인 통과      | Azure 8.0.46 TLS·팀 스키마 권한 확인. 별도 임시 API 컨테이너에서 JDBC VERIFY_IDENTITY·health UP, Flyway 비활성·DDL none으로 검증 후 삭제. 기존 collector_*17개 변화 없음                                                                               |
| 운영 MySQL 백업                 | 통과                          | 실제 TLS mysqldump, /var/lib/jobis/prod/backups/20261022-preflight.sql.gz, 31,734,099 bytes, 0600·jobis-builder 소유·gzip -t 통과                                                                                                                      |
| Flyway 초기 적용                | 미실행                        | 운영 기존 스키마는 최초 baselineVersion 0으로 V1부터 적용한 뒤 baseline 자동 허용 해제 예정. 개발 DB 초기화·마이그레이션도 별도 확인                                                                                                                   |
| 실제 인증 흐름                  | 미확인                        | 회원가입·로그인·재접속·로그아웃·CSRF·Secure cookie                                                                                                                                                                                                     |
| 실제 공고 자료                  | 원본 읽기 확인·배포 동기화 전 | collector_postings 17,635건, 최종 publish 2026-10-21 07:26:39.261672(DB 표시값). AI의 빈 SQLite 초기화와 실제 자료 공급을 구분. 배포 후 동기화 예정                                                                                                    |
| 재부팅 복구                     | 호스트 구성 통과              | 실제 재부팅 후 kernel 7.0.0-1012-aws, jenkins·jobis-builder·docker·nginx active·자동 시작, UFW 규칙 유지·추가 재부팅 필요 없음. 개발/운영 서비스는 미배포                                                                                              |
| DB/파일 복원 시험               | 미확인                        | 별도 대상에 실제 복원하고 데이터·흐름 검증                                                                                                                                                                                                             |

기반 이미지·백업용 MySQL 이미지 7개를 공식 registry digest로 고정하고 EC2 buildx inspect로 존재를 확인했다. 실제 런타임 이미지 빌드·배포 성공 여부는 별도 항목이다.

## Jenkins 초기 연결 기록

- Multibranch job `jobis`가 `master`·`develop`을 조회하고 branch indexing `SUCCESS`를 반환했다.
- 두 보호 브랜치는 아직 초기 커밋이며 Jenkinsfile을 MR로 반영하기 전이라 deploy child job은 생성되지 않았다. 이는 배포 완료 기록이 아니다.
- [jobis-cicd-validation #1](https://k15b103.p.ssafy.io:38443/job/jobis-cicd-validation/1/)이 `3b71604256bd0c983263ee73ec610641258b75fe`에서 `SUCCESS`를 반환했다. 개발·운영 lint·API 9개·AI 78개(4개 skip)·런타임 이미지 빌드까지 성공했다. 실제 DB 마이그레이션·서비스 배포를 수행하는 job은 아니다.
- 최초 의존 플러그인 다운로드에서 빠진 `bouncycastle-api`를 설치해 Jenkins 구성을 계속했다. 설치 스크립트에 필수 플러그인의 실제 active 상태 검증을 추가했고 Jenkins CLI 검증이 통과했다.
- 최초 CI/CD MR은 `develop`을 대상으로 한다. 개발 배포 검증 후 별도의 `develop` → `master` MR로 운영 반영한다.

## 후속 통합 대상

작업 중 원격 master에 고용형태 필터 수정 `a128084`가 반영됐다. 작업 브랜치에 최신 master를 통합한 뒤 최종 Jenkins 검사를 다시 수행할 예정이며, `3b71604`의 검증 성공을 최신 master·새 개발 DB 구성 통합 이후 커밋의 통과로 대신하지 않는다.

## 완료 기준

`develop`·`master`에 승인된 Jenkinsfile을 반영하고 실제 GitLab 변경 이벤트가 각 Jenkins job을 실행해야 한다. 검증·백업·배포가 통과한 SHA와 해당 환경 release manifest의 SHA가 일치해야 한다. 개발 배포 후 운영 SHA·데이터는 그대로 유지돼야 한다. 실패 시험에서 배포 중단 또는 이전 이미지 복원이 확인돼야 한다.

## 범위 한계

단위 시험·스크립트 모의 시험은 원격 webhook·TLS·DB·실제 배포 검증을 대체하지 않는다. 빈 공고 DB 또는 시험 응답은 실제 공고 공급 성공을 의미하지 않는다. 인프라 구성 완료가 모든 제품 API·GPU 추론·자동 지원 제출의 완료를 뜻하지 않는다.

AI 리뷰는 이 작업의 구현을 대상으로 한 자체 리뷰다. 팀원의 승인 기록을 대신하지 않는다. 실패·차단 항목은 해결된 후 실제 증거와 함께 상태를 갱신한다.
