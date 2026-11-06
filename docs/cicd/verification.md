# CI/CD 검증 기록

## 2026-11-06 지원서 자동 입력 개발 연결

Jenkins develop #133은 `b3a74a5cd615387fea10ee650da19f079d1304b2`를 배포하고 공개 앱 `0.1.0-preview.260`을 게시했다. 실제 다운로드 파일 해시 확인, 기존 개발 DB V1~28 보존/V29~47 적용, 웹·API·AI health, 개발 API→GPU 두4B 왕복, 실제 회원의 앱 기기 연결·새 프로세스 재연결을 확인했다. 계정의 지원 자료는0건이므로 전체 입력·저장 성공을 주장하지 않는다.

배포 뒤 개발 AI의2GiB OOM/137 재시작을 발견해, 기존 서버 여유 내에서 개발 컨테이너만4GiB로 복구했다. 앱 원래 코드의 공고10279건 조회가2121ms에 회복됐다. durable Compose 반영과 상세 증거는 [TS-0078](../records/troubleshooting/0078-automation-rollout-regressions.md), 범위·한계는 [EXP-0132 §9.22](../records/experiments/0132-packaged-repeat-material-flow.md), 사용 순서는 [서비스 연결 안내](automation-input-service.md)를 따른다. 최종 제출·운영 변경·추가 학습은 없다. 아래 기록은 각 과거 시점의 상태다.

2026-10-27 현재 팀원 승인 의무는 [ADR-0058](../adr/0058-optional-peer-approval.md)로 폐지했다. 아래 승인 관련 내용은 당시 검증 기록이며 현재의 병합 조건으로 적용하지 않는다.

- 기준일: 2026-10-22
- 작업 기준 커밋: `e857f8a` (`master`), 작업 브랜치 `feature/jenkins-cicd`
- 상태: 개발·운영 자동 배포·공개 HTTPS 인증·개발 동일 SHA 재배포·실제 이전 버전 복원과 재전진 검증 성공. 아래 실행 시점의 증거이며, 최종 문서 반영 후 배포 SHA는 Jenkins와 공개 release manifest에서 확인한다.

## 확인된 사실

| 대상              | 확인 내용                                                                                                                                                              | 근거                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| 시작 저장소       | `master`와 `origin/master` 일치, 미커밋 변경 없음, 원격 develop 없음                                                                                                   | `git status`, `git fetch`, 원격 branch 확인                          |
| EC2               | `k15b103.p.ssafy.io` Ubuntu 계정 SSH 접속                                                                                                                              | 제공 PEM을 통한 키 인증. 비밀 값 출력 없음                           |
| 초기 자원         | Ubuntu 24.04.4, 4 vCPU, 메모리 약 15 GiB, 루트 디스크 약 309 GiB                                                                                                       | 원격 시스템·메모리·디스크 읽기                                       |
| 초기 방화벽       | UFW 활성, 기본 incoming deny, SSH 22만 허용                                                                                                                            | 원격 `ufw status verbose`                                            |
| 호스트 도구 설치  | Jenkins 2.580.1, Docker 29.9.2, Compose 5.6.1, Nginx 1.24.0, Java 21·certbot                                                                                           | 공식 APT 설치와 원격 버전 확인                                       |
| Jenkins 기본 보안 | loopback 18880, 컨트롤러 executor 0, TCP agent 포트 비활성, matrix-auth에서 jobis-admin만 ADMINISTER·익명 조회 불가                                                    | 원격 Jenkins 설정 확인                                               |
| develop 생성      | GitLab 프로젝트 1457101, e857f8a 기준                                                                                                                                  | GitLab 생성·조회 결과                                                |
| 프로젝트 토큰     | checkout은 jobis-jenkins-cicd(ID 46563, Developer30, api/read_repository), API는 jobis-jenkins-status(ID 46570, 사용자33812, Maintainer40, api). 둘 다 만료 2027-01-20 | 보호 브랜치 status API 403 확인 후 gitlab-api만 교체. 실제 값 미기록 |

## 서버 적용 경로

- UFW: 기존 SSH 22 유지, 80(ACME)·18443·28443·38443 허용. UFW 활성 유지.
- Nginx: `/etc/nginx/sites-available/jobis-acme`, `/etc/nginx/sites-available/jobis-https`와 sites-enabled 링크.
- 인증서: `/etc/letsencrypt/live/k15b103.p.ssafy.io/`의 인증서·개인 키. 개인 키 값은 기록하지 않음.
- 재현 소스: `infra/jenkins/bootstrap-host.sh`, Nginx·Jenkins·agent 설정 파일.

## 검증 상태

| 항목                            | 상태                      | 완료에 필요한 증거                                                                                                                                                                                                                                     |
| ------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 저장소 문서·쉘 정적 검사        | 통과                      | 문서 상대 링크·새 CI/CD 문서/ADR Prettier·git diff --check, 배포 스크립트 bash -n·Compose config --quiet                                                                                                                                               |
| Jenkinsfile 문법                | 통과                      | Jenkins declarative-linter 검사 성공                                                                                                                                                                                                                   |
| 익명 접근·웹훅 인증             | 통과                      | Jenkins 익명 API 요청 403, 잘못된 webhook secret 요청 401 확인                                                                                                                                                                                         |
| 웹 lint·정적 빌드               | 통합 검증 통과            | validation #2 SUCCESS, SHA 742a578. 최신 master·개발 DB 구성 통합 후 dev/prod 웹 lint·정적 빌드 성공                                                                                                                                                   |
| API Maven 검사                  | 통합 검증 통과            | validation #2에서 API 9개 통과                                                                                                                                                                                                                         |
| AI pytest                       | 통합 검증 통과            | validation #2에서 79 passed, 4 skipped. skip은 통과로 집계하지 않음                                                                                                                                                                                    |
| 배포 실패·이미지 복원 시험      | 모의 시험 통과            | 최종 EC2 test-deploy.sh exit 0. 초기 배포·이력·환경/DB 분리·Compose/HTTP/백업 실패·수동 롤백·최초 실패 중단·태그 재빌드 후 image ID 유지·개발 overlay 분리/변경 방지·개발 백업 network/CA 전달·잘못된 CA 경로/형식 거부 검사. 실제 DB·서비스 변경 없음 |
| master·develop 보호             | 통과                      | 두 브랜치 push No one, merge Maintainer, force push false를 GitLab API에서 확인                                                                                                                                                                        |
| MR 승인·Jenkinsfile 원격 반영   | 개발·운영 완료            | 이번 초기 설정의 사용자 명시 승인으로 MR !21/!22 develop 반영·MR !23 master 반영. 일반 팀원 승인 규칙 유지                                                                                                                                             |
| agent executor 1                | 통과                      | jobis-builder가 WebSocket으로 연결, label jobis-build·executor 1·작업 경로 /var/lib/jobis-builder 확인                                                                                                                                                 |
| GitLab API·checkout Credentials | 통과                      | API 토큰 분리 후 보호 브랜치 jenkinsci/branch running 및 최종 success 상태 전송 확인, checkout 성공                                                                                                                                                    |
| TLS 외부 접속                   | 통과                      | Jenkins 로그인·개발/운영 루트·web/API/AI health·release HTTPS200·인증서 검증. 만료2027-01-20                                                                                                                                                           |
| 인증서 자동 갱신                | 시험 통과                 | certbot renew --dry-run 성공. 실제 자동 갱신 시점의 성공은 이후 운영 로그로 확인                                                                                                                                                                       |
| GitLab 웹훅                     | 실제 두 브랜치 통과       | 프로젝트1457101, webhook843793, Push만·SSL검증 활성. 실제 develop14639908/14640084·master14640115 HTTP200                                                                                                                                              |
| develop 자동 배포               | #3·#4·#5 성공             | #3 자동 배포·#4 동일SHA 재배포6c5296f 성공, 보존ID·release.env불변·GitLab success 확인. #5 문서 반영4347c687 배포 후 실제 이전 이미지 복원·재전진 통과                                                                                                 |
| master 자동 배포                | #1 성공                   | MR !23 병합 SHAa466fb57bb7ede97066cc9b842238b84287ea134, 실제 webhook14640115 HTTP200, master #1 SUCCESS. 운영 current·release SHA일치                                                                                                                 |
| 두 환경 격리                    | 개발 실제 검증 통과       | jobis-dev-db healthy, MySQL8.4·내부24483·host publish 없음. 전용 스키마·계정·CA 및 운영 Azure 분리. 개발 JDBC VERIFY_IDENTITY·Flyway V1·인증 검증 통과                                                                                                 |
| MySQL 연결·권한                 | 운영 읽기·JDBC 확인 통과  | Azure 8.0.46 TLS·팀 스키마 권한 확인. 별도 임시 API 컨테이너에서 JDBC VERIFY_IDENTITY·health UP, Flyway 비활성·DDL none으로 검증 후 삭제. 기존 collector_*17개 변화 없음                                                                               |
| 운영 MySQL 백업                 | 통과                      | 실제 TLS mysqldump, /var/lib/jobis/prod/backups/20261022-preflight.sql.gz, 31,734,099 bytes, 0600·jobis-builder 소유·gzip -t 통과                                                                                                                      |
| Flyway 초기 적용                | 두 환경 통과              | 개발 V1·운영 baseline0/V1 성공 및 인증3표. 운영 collector17표 이름·공고17,635건 유지, 일회성 baseline2키 제거·API재생성/healthy·런타임 키 없음 확인                                                                                                    |
| 실제 인증 흐름                  | 개발·운영 외부 HTTPS 통과 | 인증서 체인·hostname 검증 상태에서 양환경 가입200·오답로그인401·정상로그인/me200·logout204·폐기세션401. 쿠키 속성·CSRF 누락·상대환경 쿠키/Origin 차단, 정확한 QA 계정 정리 확인                                                                        |
| 실제 공고 자료                  | 두 환경 API·Chrome 통과   | 각 SQLite 원본17,635건·공개 API 공고 묶음4,989건. Chrome 개발·운영 달력 실제 공고 표시. 운영 READ ONLY 전체71,327행 동기화                                                                                                                             |
| 재부팅 복구                     | 호스트 구성 통과          | 앱 배포 전 실제 재부팅 후 kernel 7.0.0-1012-aws, jenkins·jobis-builder·docker·nginx active·자동 시작, UFW 유지·추가 재부팅 필요 없음. 앱 배포 후 재부팅은 별도                                                                                         |
| DB/파일 복원 시험               | 개발 SQL 복원 통과        | 새 scratch 스키마에 실제 복원하여 4표·Flyway V1·회원/credential/session 0건 확인 후 scratch만 삭제. 운영 DB·AI 파일 복원은 미실행                                                                                                                      |

기반 이미지·백업용 MySQL 이미지 7개를 공식 registry digest로 고정하고 EC2 buildx inspect로 존재를 확인했다. 실제 런타임 이미지 빌드·배포 성공 여부는 별도 항목이다.

## Jenkins 초기 연결 기록

- Multibranch job `jobis`가 `master`·`develop`을 조회하고 branch indexing `SUCCESS`를 반환했다.
- 최초 scan 당시 두 보호 브랜치에는 Jenkinsfile이 없어 deploy child job이 없었다. 이후 MR !21 develop 병합으로 개발 child job이 생성됐다. 최초 scan 자체를 배포 완료로 집계하지 않는다.
- [jobis-cicd-validation #1](https://k15b103.p.ssafy.io:38443/job/jobis-cicd-validation/1/)이 `3b71604256bd0c983263ee73ec610641258b75fe`에서 `SUCCESS`를 반환했다. 개발·운영 lint·API 9개·AI 78개(4개 skip)·런타임 이미지 빌드까지 성공했다. 실제 DB 마이그레이션·서비스 배포를 수행하는 job은 아니다.
- 최초 의존 플러그인 다운로드에서 빠진 `bouncycastle-api`를 설치해 Jenkins 구성을 계속했다. 설치 스크립트에 필수 플러그인의 실제 active 상태 검증을 추가했고 Jenkins CLI 검증이 통과했다.
- 최초 CI/CD MR !21을 develop에 병합했고 jobis/develop #1이 실제 자동 배포에 성공했다. 개발 검증 후 별도의 develop → master MR로 운영 반영한다.

## 통합·승인·실행 기록

- master의 고용형태 필터 수정 `a128084`를 `97116a5`에서 통합했다. [validation #2](https://k15b103.p.ssafy.io:38443/job/jobis-cicd-validation/2/)는 공개 공고 동기화까지 포함한 `742a578`에서 `SUCCESS`였다. API 9개·AI 79개(4개 skip)·개발/운영 웹 검사가 통과했다. validation job은 실제 배포를 수행하지 않는다.
- 사용자가 “이번 초기 설정은 내가 승인하니 개발·운영 병합과 배포까지 진행”이라고 명시 승인했다. 이 예외는 이번 초기 설정에 한정하며 일반 MR의 팀원 1명 승인 규칙이나 직접 push 금지를 변경하지 않는다.
- [MR !21](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/21)을 develop에 병합했다. [jobis/develop #1](https://k15b103.p.ssafy.io:38443/job/jobis/job/develop/1/)은 병합 SHA `d4dda42177f4536d064f100ee59e6af8b62c574e`의 검사·빌드·백업·실제 배포에 성공했다.
- Developer 토큰의 보호 브랜치 commit status 보고가 403으로 실패했다. checkout용 토큰은 유지하고 API만 프로젝트 Maintainer 토큰으로 분리했다. 이후 develop #2의 `jenkinsci/branch` running 상태 전송을 확인했다. 브랜치 직접 push 차단은 유지했다.
- [jobis/develop #2](https://k15b103.p.ssafy.io:38443/job/jobis/job/develop/2/)는 `FAILURE`다. 동일 SHA 재빌드에서 Docker 29 containerd가 태그를 잃은 과거 manifest ID를 제거해 Compose 재배포가 실패했다. 기존 #1 컨테이너·데이터·공개 URL은 정상 유지됐다. 별도 보존 태그·최초 이미지 기록과 배포/복원 전 ID 검증을 추가했다. 모의 재태그·삭제·변조·복원 시험은 통과했다.
- Docker 29.9.2의 별도 scratch 이미지로 같은 태그를 재빌드해 새 ID로 이동시킨 뒤, 보존 태그를 둔 이전 ID의 조회·ID와 태그 일치·최초 ID 재사용을 실제 확인했다. 시험 이미지·임시 파일을 정리했다.
- 이미지 보존 수정 `7f4ebd9`를 [MR !22](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/22)로 develop에 병합했다. 실제 webhook `14640084`가 HTTP 200을 반환했고 [develop #3](https://k15b103.p.ssafy.io:38443/job/jobis/job/develop/3/)의 자동 검사·빌드·배포가 `SUCCESS`였다. 병합·배포 SHA는 `6c5296fdeeca179e9098200821e74bdc487128dd`다.
- [develop #4](https://k15b103.p.ssafy.io:38443/job/jobis/job/develop/4/)에서 같은 SHA를 다시 빌드·배포해 `SUCCESS`를 확인했다. 보존 태그·ID와 `check_release` 검사가 통과했고 `release.env` SHA-256은 전후 모두 `adf324f20a06e8bd8030a11034bc3aaa66b4d4044beb3e0b028fb62519cbc75f`로 같았다. GitLab `jenkinsci/branch`의 `success` 보고도 확인했다.
- [MR !23](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/23)으로 develop을 master에 병합했다. 운영 SHA는 `a466fb57bb7ede97066cc9b842238b84287ea134`이며 실제 master webhook `14640115`가 HTTP 200을 반환했다. [master #1](https://k15b103.p.ssafy.io:38443/job/jobis/job/master/1/)이 자동 생성되어 검사·빌드·백업·배포에 `SUCCESS`를 반환했다. 운영 current·release SHA도 일치했다.
- 운영 `pull-public-data.sh`의 실제 READ ONLY 동기화가 성공했다. 전체 복제 행 71,327개·공고 원본 17,635개이며 중앙 최종 publish 값은 `2026-10-21 07:26:39.261672`였다. Chrome에서 운영 루트와 달력의 실제 기업 공고 표시를 확인했고, 공고 API는 4,989건이었다. web·API·AI·release는 외부 HTTPS 200, release SHA는 `a466fb57bb7ede97066cc9b842238b84287ea134`였다.
- 운영 Azure에서 baseline 0·V1 성공과 인증 3표 생성을 확인했다. 사전 dump의 `collector_*` 17개 테이블 이름이 완전히 일치했고 공고 17,635건을 유지했다. `prod.env`의 baseline 설정 두 키만 제거해 나머지 내용·root:jobis-builder·0640 권한을 보존했다. API만 재생성해 healthy·런타임의 두 키 제거를 확인했으며 웹·AI 컨테이너 ID는 그대로였다. `check_release`와 외부 API health도 통과했다.
- 최초 검증을 마친 `jobis-cicd-validation` job은 비활성화했다. 실제 개발·운영 배포는 `jobis`의 두 branch job이 수행한다.
- develop #3의 Compose 교체 중 API healthy를 기다리는 동안 웹이 잠시 내려가 외부 502를 수십 초 관측했다. 현재 한 세트 교체 방식의 중단 가능성을 운영 문서에 명시했으며 무중단 배포로 보고하지 않는다.
- 개발 공개 HTTPS의 루트·health 3종·release 응답 200과 공개 공고 API 200·실제 자료를 확인했다. 공개 공고 API는 공고 묶음 기준 total/items 4,989건이고 SQLite 원본은 17,635건이다. Chrome 달력을 새로고침해 DB하이텍·현대·CJ 등 실제 공고 표시를 확인했다. 공고 동기화 후 새로고침하여 정상 표시를 확인했다. 최초 빈 표시의 정확한 원인은 분석하지 않았다. 루트 화면의 시험 배너와 아직 구현되지 않은 제품 기능은 배포 성공과 별도로 관리한다.
- `npm audit --omit=dev`의 운영 의존성 취약점은 0건이다. 전체 `npm ci`에는 개발 도구 관련 high 5건 경고가 있으며 이번 작업과 무관한 의존성 변경은 하지 않았다.

## 개발 DB 실제 시험과 정리

API 이미지 `jobis/api:3b71604256bd0c983263ee73ec610641258b75fe`의 임시 컨테이너를 호스트 공개 포트 없이 실행했다. JDBC `VERIFY_IDENTITY`·health UP·Flyway V1·인증 흐름을 검증했다. MySQL 내부24483과 `TLS_AES_128_GCM_SHA256`을 확인했고, 같은 trusted CA라도 hostname `127.0.0.1` 불일치·평문 TCP·`mysql.user` 접근은 거부됐다.

UUID로 식별한 시험 계정 1개와 해당 credential·session만 삭제했다. 임시 API 컨테이너·시험 스크립트·식별 journal을 정리하고 개발 DB의 4개 테이블·V1 이력·볼륨·비밀과 healthy 상태를 유지했다. 이 시험은 운영 Azure 검증이나 공개 HTTPS 전체 화면 검증을 대신하지 않는다.

2026-10-22 02:11 UTC에 jobis-builder 권한으로 다음 개발 백업을 만들고 실제 SQL 복원을 시험했다.

- 경로: `/var/lib/jobis/dev/backups/preflight-after-migration-20261022T021115Z-6e86845876184481.sql.gz`
- 크기·권한: 2,175 bytes, `0600`, jobis-builder 소유.
- SHA-256: `179d1fbc51bde72d6ffb5b6e29ebf4a0abd1358cebcdaa8bc662d5bca5578181`.
- gzip 무결성과 원본 dump에 `CREATE DATABASE`·`USE`·스키마를 명시한 참조가 없음을 확인한 뒤 새 scratch 스키마에 복원했다.
- 복원 결과: 4개 테이블, Flyway V1 성공, 회원·credential·session·시험 계정 0건. 정확히 그 scratch만 삭제하고 제거를 확인했다. Azure에는 접근하지 않았으며 백업은 보존했다.

## 개발 공개 HTTPS 인증 검증

공개 release `d4dda42177f4536d064f100ee59e6af8b62c574e`에서 Windows HTTPS 클라이언트의 인증서 체인·호스트명 검증을 활성화한 채 `https://k15b103.p.ssafy.io:28443`의 Nginx 전체 경로를 시험했다. 실제 공고는 17,635건이었다.

- 회원가입 200, 잘못된 비밀번호 로그인 401, 정상 로그인 200, 쿠키 세션의 `/me` 200, 로그아웃 204, 폐기된 세션 재전송 401.
- 세션 쿠키는 host-only·Secure·HttpOnly·SameSite=Lax, CSRF 쿠키는 Secure·HttpOnly임을 확인했다.
- CSRF 누락·운영 이름의 CSRF 쿠키는 403이었다. 운영 Origin `18443`의 OPTIONS와 실제 가입 POST는 403, 개발 Origin `28443`은 허용됐다.
- 프런트 구현과 같이 변경 요청 전마다 CSRF를 새로 조회했다. UUID로 식별한 자체 시험 계정과 연결 credential·session만 삭제하고 임시 journal·스크립트를 정리했다.

이 결과는 앞선 비공개 API 컨테이너 시험과 별도의 외부 HTTPS 증거다. 운영 환경 자체 검증이나 프런트의 모든 사용자 동작 확인을 대신하지 않는다.

## 운영 공개 HTTPS 인증 검증

운영 release `a466fb57bb7ede97066cc9b842238b84287ea134`, 공고 원본 17,635건 상태에서 `https://k15b103.p.ssafy.io:18443`의 실제 외부 HTTPS 경로를 별도로 검증했다. 인증서 체인·호스트명 검증을 활성화했고 web·API·AI 응답은 200이었다.

- 회원가입 200, 오답 로그인 401, 정상 로그인 200, 쿠키 세션의 `/me` 200, 로그아웃 204, 이전 세션 재전송 401.
- `JOBIS_prod_SESSION`·`XSRF_prod_TOKEN`의 host-only·Secure·HttpOnly·SameSite=Lax 속성을 확인했다.
- CSRF 없음·개발 이름 CSRF 쿠키는 403, 개발 이름 세션 쿠키는 401이었다. 개발 Origin `28443`의 OPTIONS·실제 가입 POST는 403, 운영 동일 출처 `18443`은 허용됐다.
- Azure에는 `VERIFY_IDENTITY`로 연결해 포트 3306·`TLS_AES_128_GCM_SHA256`을 확인했다. 이 cipher는 초기 별도 클라이언트가 확인한 cipher와 달라도 해당 세션의 실제 협상 결과다.
- 사전 부재를 확인한 정확한 UUID 시험 회원과 연결 credential·session만 삭제하고 0건을 확인했다. 이 인증 시험에서 `collector_*`를 조회·변경하지 않았으며 임시 journal·스크립트를 정리했다.

운영 시험은 개발 인증 시험과 별도 증거다. 같은 호스트의 다른 포트가 쿠키 자체를 격리하지 않는다는 브라우저 경계는 그대로이며, 위 시험은 환경별 쿠키 이름·Origin·CSRF 처리 결과를 확인한 것이다.

## 실제 개발 이미지 복원·재전진 검증

운영 문서 4개를 커밋 `e6d2be3`으로 정리해 [MR !24](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/24)로 develop에 반영했다. [develop #5](https://k15b103.p.ssafy.io:38443/job/jobis/job/develop/5/)는 병합 SHA `4347c687590cf9fa15dc674d3c1f47d3c19c2df5`에서 `SUCCESS`였다.

Jenkins develop workspace에서 jobis-builder 권한으로 `rollback.sh dev`를 두 차례 실행했다.

1. `4347c687590cf9fa15dc674d3c1f47d3c19c2df5` → `6c5296fdeeca179e9098200821e74bdc487128dd` 이전 이미지 복원 성공.
2. `6c5296fdeeca179e9098200821e74bdc487128dd` → `4347c687590cf9fa15dc674d3c1f47d3c19c2df5` 재전진 성공.

양방향에서 외부 HTTPS web·API·AI·release SHA 일치와 AI 공고 17,635건 보존을 확인했다. 개발 DB 컨테이너·Flyway 이력·인증 3표의 행 수·백업 목록은 변하지 않았다. 운영 SHA `a466fb57bb7ede97066cc9b842238b84287ea134`와 API·AI·웹 컨테이너 ID도 그대로였고 API UP·공고 17,635건을 유지했다. 시험 종료 시 개발 current는 `4347c687...`, previous는 `6c5296f...`였다.

처음에는 sudo 전환 후 ubuntu 홈의 현재 디렉터리 접근 권한 때문에 Compose 검증 전에 종료돼 상태가 바뀌지 않았다. 실행 경로를 Jenkins workspace로 명시한 뒤 위 양방향 시험이 통과했다. 실제 복원 과정에서 DB를 되돌리지 않았으며, 시험 뒤 코드·운영 문서를 수정하지 않았다.

## 2026-10-26 Google OAuth 배포 설정 점검

개발 사이트 `https://k15b103.p.ssafy.io:28443/auth/`는 HTTP 200이지만 배포된 JavaScript 번들의 Google Identity Services 초기화 값이 빈 `client_id`임을 확인했다. 저장소의 웹 빌드 인자 전달은 존재하므로, 배포 환경 파일의 `GOOGLE_OAUTH_CLIENT_ID`가 없거나 비어 있어도 기존 `ci.sh`가 성공한 것이 직접 원인이다.

- `GOOGLE_OAUTH_CLIENT_ID`의 파일 존재·빈 값·형식을 이미지 빌드 전에 검사하도록 변경했다.
- 정상 값, 빈 값, 잘못된 형식, 파일 누락 시험과 Bash 구문 검사를 통과했다.
- 기존 전체 모의 배포 시험은 로컬 Windows Git Bash에 `flock`이 없어 기본 실행이 중단됐다. 시험용 `flock` 대체 후에는 첫 개발 배포까지 성공했지만 Windows의 심볼릭 링크 해석이 Linux와 달라 `current` 링크 확인에서 중단됐다. Jenkins Linux에서 다시 확인한다.
- 이후 사용자가 서버 SSH PEM을 저장소 작업 폴더에 추가해 두 환경 파일을 직접 점검했다. `/etc/jobis/dev.env`와 `/etc/jobis/prod.env`에는 해당 키가 없었고, 각각 원본 백업을 만든 뒤 같은 `GOOGLE_OAUTH_CLIENT_ID`를 한 줄씩 추가했다. 두 파일의 `640 root:jobis-builder` 권한은 유지했다. MR 병합, `develop` 재배포와 실제 Google 계정 로그인은 아직 미검증이다.

## 확인 범위

초기 raw secret 중복 사본·DB 자격증명 중복 파일·일회성 초기 보안 설정·임시 helper를 정리했다. Jenkins의 `useSecurity=true`·matrix 권한·컨트롤러 executor 0과 암호화 Credentials·master key·런타임 환경 파일·agent secret이 유지됨을 확인했다. 로컬 제한 ACL 인계 폴더에는 관리자·checkout 토큰·API 토큰 JSON 3개만 남겼다.

두 보호 브랜치의 실제 GitLab 변경 이벤트로 Jenkins job이 실행되고 검사·빌드·백업·배포가 성공했다. 공개 release SHA와 배포 대상 SHA를 대조했다. 실제 개발 복원·재전진이 운영 SHA·컨테이너·공고 건수를 바꾸지 않은 것도 확인했다. 실패 조건은 모의 시험, 이전 정상 이미지 복원은 실제 환경에서 각각 검증했다.

## 범위 한계

단위 시험·스크립트 모의 시험은 원격 webhook·TLS·DB·실제 배포 검증을 대체하지 않는다. 빈 공고 DB 또는 시험 응답은 실제 공고 공급 성공을 의미하지 않는다. 인프라 구성 완료가 모든 제품 API·GPU 추론·자동 지원 제출의 완료를 뜻하지 않는다.

AI 리뷰는 이 작업의 구현을 대상으로 한 자체 리뷰다. 팀원의 승인 기록을 대신하지 않는다. 실패·차단 항목은 해결된 후 실제 증거와 함께 상태를 갱신한다.
