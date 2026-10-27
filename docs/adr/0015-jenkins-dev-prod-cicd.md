# ADR-0015: Jenkins 기반 개발·운영 자동 배포

- **상태:** 승인 (2026-10-22 사용자 요청에 따른 CI/CD·브랜치 전환 결정, 실제 구축 상태는 별도 검증). 개발 DB의 배치 결정은 [ADR-0016](0016-ec2-development-mysql.md), 팀원 승인 의무 조항은 [ADR-0058](0058-optional-peer-approval.md)로 일부 대체됨
- **날짜:** 2026-10-22
- **결정자:** 사용자 — 제공 EC2에서 Jenkins로 develop·master의 CI/CD와 자동 배포, 운영 문서화 요청

## 배경

저장소는 `master`를 통합 기준으로 사용하고 있으며 `develop`, Jenkinsfile, 서비스 배포 Dockerfile이 없었다. 사용자는 GitLab과 Jenkins를 연결해 개발·운영 환경을 각각 자동 배포하도록 요청했다. 제공 EC2 `k15b103.p.ssafy.io`는 Ubuntu 24.04.4, 4 vCPU, 메모리 약 15 GiB, 루트 디스크 약 309 GiB로 SSH 접속을 확인했다. 추가 서버·유료 자원 없이 두 환경과 Jenkins를 구성한다.

중앙 MySQL은 ADR-0004·0006·0007의 별도 제공 DB를 유지한다. GPU는 미배정이며, 아직 구현되지 않은 `services/runner`나 실제 모델을 이번 배포에서 완료로 간주하지 않는다.

## 검토한 선택지

| 선택지                                           | 장점                                                         | 단점                                                                  |
| ------------------------------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------- |
| 기존 계획인 GitLab CI + GitLab Runner            | GitLab에 검사·배포 상태 집중                                 | 사용자가 선택한 Jenkins 운영 방식과 다름                              |
| 브랜치별 Jenkins 일반 Pipeline 2개               | 각 환경 설정이 독립적이고 단순                               | 같은 저장소의 Jenkinsfile·트리거 설정이 중복됨                        |
| Jenkins Multibranch Pipeline + Compose 환경 분리 | 같은 Jenkinsfile로 브랜치별 검사·배포, GitLab 변경 자동 감지 | 한 EC2의 자원·장애 영역을 공유하고 Jenkins 운영이 필요함              |
| 별도 서버·개별 도메인으로 완전 분리              | 장애와 브라우저 쿠키 경계를 더 강하게 분리                   | 추가 제공 서버와 DNS 권한이 확인되지 않았고 추가 지출은 허용되지 않음 |

## 결정

1. CI/CD는 **Jenkins Multibranch Pipeline**으로 전환하고 GitLab Branch Source 플러그인과 프로젝트 Push 웹훅으로 연결한다. 웹훅 경로는 `/gitlab-webhook/post`다. GitLab의 별도 Jenkins Integration을 중복 활성화하지 않는다.
2. 일반 작업은 `develop`에 MR로 통합하고 검증한 `develop`을 `master`에 MR로 반영한다. `develop`은 개발, `master`는 운영 환경에 자동 배포한다. 직접 커밋·push 금지와 최소 팀원 1명 승인 규칙은 유지한다.
3. 한 EC2에서 `jobis-dev`·`jobis-prod` Docker Compose 프로젝트를 사용한다. 네트워크·파일·캐시·배포 이력을 환경별로 나누고 별도 제공 MySQL의 스키마·계정도 분리한다. 운영 MySQL을 EC2에 새로 설치하는 방식으로 대체하지 않는다.
4. 호스트 Nginx가 TLS를 종료한다. 운영 `18443`, 개발 `28443`, Jenkins `38443`의 HTTPS 포트를 사용하고 서비스 컨테이너는 내부 네트워크 또는 호스트 loopback으로만 연결한다. SSH `22` 접근과 UFW 활성 상태를 유지한다. HTTP-01 인증서 발급·갱신을 선택하면 `80`은 ACME 검증 용도로 연다.
5. Jenkins 컨트롤러 executor는 0, 전용 빌드 agent는 1로 구성한다. 작은 단일 EC2에서 두 브랜치의 빌드를 직렬 실행한다. Docker를 제어하는 agent는 호스트에 강한 권한이 있으므로 신뢰한 저장소·승인한 브랜치만 배포한다.
6. 빌드·시험이 성공한 커밋의 이미지만 배포한다. 웹의 `NEXT_PUBLIC_*`는 환경별 빌드 인자로 고정하고, 서버 비밀은 Git·이미지 밖의 제한된 서버 설정에 둔다. 새 버전의 상태 확인 실패 시 이전 이미지 구성을 복원한다. 이미지 롤백은 DB 마이그레이션 되돌리기가 아니다.
7. 같은 호스트의 다른 포트는 쿠키를 격리하지 않는다. 세션·CSRF 쿠키 이름은 환경별로 나눠 충돌을 막되, 이를 개발·운영 간 비밀 격리로 간주하지 않는다. 신뢰 수준이 다른 환경이나 실제 사용자 자료를 분리할 때는 별도 호스트명과 쿠키 정책을 검토한다.
8. 설치·변경·검증·실패·미실행 사항은 `docs/cicd`에 기록한다. 실제 원격 검증 결과가 없는 항목은 완료로 표시하지 않는다.

## 결과

- ADR-0003의 결정 8 중 GitLab CI 선택을 대체한다. EC2·제공 DB·추가 지출 0원·GPU 경계는 유지한다.
- 개발 배포로 운영 Compose를 교체하지 않으며 DB·파일 보존을 배포 완료 조건에 포함한다.
- 한 서버 장애는 Jenkins와 두 환경에 함께 영향을 준다. 백업 복구·인증서 갱신·자원 정리·제공 기간 종료 전 자료 반출이 운영 절차에 필요하다.
- 브랜치 이름과 Jenkinsfile의 존재, 웹 HTTP 200만으로 CI/CD 완료를 보고하지 않는다. GitLab 이벤트 → Jenkins 커밋 checkout → 시험·빌드 → 해당 환경 배포 → 실제 응답을 확인한다.
- 설정 도입과 제품 전체 기능 인수는 별개다. GPU 모델 추론·지원서 제출·미구현 개인 자료 API는 이번 인프라 작업의 성공으로 대체하지 않는다.

## 근거

- [Jenkins Multibranch Pipeline](https://www.jenkins.io/doc/book/pipeline/multibranch/)
- [GitLab Branch Source 플러그인](https://plugins.jenkins.io/gitlab-branch-source/)
- [GitLab 웹훅](https://docs.gitlab.com/user/project/integrations/webhooks/)
- [Docker Compose 프로젝트 이름](https://docs.docker.com/compose/how-tos/project-name/)
- [Docker와 방화벽](https://docs.docker.com/engine/network/packet-filtering-firewalls/)
- [Next.js 환경 변수의 빌드 시점 고정](https://nextjs.org/docs/app/guides/environment-variables)
- [RFC 6265 쿠키의 포트 간 격리 한계](https://httpwg.org/specs/rfc6265.html#section-8.5)
