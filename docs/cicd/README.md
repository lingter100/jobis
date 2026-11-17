# Jenkins CI/CD 운영 문서

`develop`의 변경은 개발 환경, `master`의 변경은 운영 환경에 배포하는 구성이다. GitLab 프로젝트의 Push 웹훅이 Jenkins Multibranch Pipeline을 시작하고, 개발은 이미지·배포 뒤 별도 후속 검증을 예약하고, 운영은 서비스 시험을 통과해야 배포한다. 문서만 바뀐 개발 빌드는 검증 기준 이후 변경을 비교해 생략한다.

`master`의 새 배포는 [DB 전체 반영 절차](database-promotion.md)에 따라 개발 MySQL의 구조·데이터도 운영에 복사한다. 최초에는 기존 운영 자료를 개발에 보존하며, 이후 운영에만 생긴 자료는 다음 배포에서 삭제된다([ADR-0018](../adr/0018-database-snapshot-promotion.md)).

개발·운영의 실제 GitLab 웹훅 → Jenkins 검사·빌드·백업·배포가 성공했다. 이 문서는 구성과 운영 절차를 설명하며, 배포 SHA·실행 링크·실패 수정·검증 한계는 [검증 기록](verification.md)을 확인한다.

| 문서                                             | 확인할 내용                                           |
| ------------------------------------------------ | ----------------------------------------------------- |
| [구성 및 설치](setup.md)                         | EC2·포트·TLS·계정·비밀 설정, Jenkins·GitLab 연결 순서 |
| [운영자 자격 증명 보관](setup.md#운영자-인계-파일) | 저장소 외부 암호화 보관·교체·접근 검증 |
| [운영 및 복구](operations.md)                    | 변경 배포, 상태 확인, 장애 대응·롤백·백업·갱신        |
| [Windows 앱 자동 배포](desktop-preview.md)       | develop 병합의 exe 버전 증가·빌드·게시·재실행·실패 복구 |
| [지원서 자동 입력 서비스](automation-input-service.md) | 기존 개발 자료·PC 앱·GPU 모델 연결, 승인·저장·재조회와 중단 기준 |
| [이력 첨부 저장·복구](career-attachments-storage.md) | 비공개 영속 볼륨, 암호화 키, SQL/파일 쌍 백업, 운영 복제 차단 |
| [Mattermost 배포 알림](notifications.md)         | 웹훅·Jenkins 인증정보, 환경별 알림, 전송 실패 대응    |
| [변경 기록](changes.md)                          | 기존 상태, 수정한 저장소 파일·서버·GitLab 설정과 이유 |
| [검증 기록](verification.md)                     | 실제 명령·대상 커밋·결과, 아직 확인하지 않은 범위     |
| [ADR-0015](../adr/0015-jenkins-dev-prod-cicd.md) | Jenkins·두 브랜치·한 EC2 구성을 선택한 근거와 한계    |
| [ADR-0016](../adr/0016-ec2-development-mysql.md) | 개발 전용 EC2 MySQL·운영 Azure MySQL 분리 승인        |
| [Git 워크플로](../conventions/git-workflow.md)   | 작업 브랜치 → develop → master, 승인·보호 규칙        |

## 환경

| 대상    | 브랜치         | 주소                               | Compose 프로젝트 | 호스트 내부 웹 연결 |
| ------- | -------------- | ---------------------------------- | ---------------- | ------------------- |
| 운영    | `master`       | <https://k15b103.p.ssafy.io:18443> | `jobis-prod`     | `127.0.0.1:18080`   |
| 개발    | `develop`      | <https://k15b103.p.ssafy.io:28443> | `jobis-dev`      | `127.0.0.1:28080`   |
| Jenkins | 두 브랜치 관리 | <https://k15b103.p.ssafy.io:38443> | 호스트 운영 구성 | `127.0.0.1:18880`   |

두 환경의 외부 HTTPS·health와 실제 공고 화면을 확인했다. 한 서버에서 빌드와 두 환경을 실행하므로 Jenkins 전용 agent의 executor를 1로 제한한다.

```mermaid
flowchart LR
  G[GitLab MR 병합] --> W[Push 웹훅]
  W --> J[Jenkins Multibranch Pipeline]
  J --> B{브랜치}
  B -->|develop| S{검증 이후 문서만 변경}
  S -->|예| K[기존 배포 유지]
  S -->|아니오| I[런타임 이미지 빌드]
  I --> D[jobis-dev 배포 및 상태 확인]
  D --> Q[후속 검증 job 비동기 예약]
  Q --> V[서비스 검사와 필요한 앱 생성·게시]
  V --> C[(검증 완료 SHA)]
  B -->|master| T[서비스 시험과 이미지 빌드]
  T --> P[DB 승격과 jobis-prod 배포]
  D --> DD[(EC2 내부 개발 MySQL·파일)]
  P --> PD[(운영용 제공 MySQL 스키마·파일)]
```

분리된 후속 job의 코드·검증은 [ADR-0178](../adr/0178-cicd-post-deploy-and-desktop-inputs.md)·[EXP-0190](../records/experiments/0190-cicd-four-improvements.md)를 따른다. 이번416은 MR까지만 공유하며 서버 job 등록·병합·배포와 전체 queue 통합 검증은 수행하지 않았다.

## 적용 범위

- 현재 구현된 Next.js 정적 화면, Spring API, FastAPI 공고 서비스를 배포 대상으로 한다.
- 운영 DB는 제공 Azure MySQL 8.0.46, 개발 DB는 사용자 승인된 EC2 내부 MySQL 8.4로 분리한다. 개발 DB는 외부 포트를 공개하지 않으며 별도 계정·데이터·자체 CA를 사용한다. 실제 초기화·연결 결과는 검증 기록을 따른다.
- GPU 모델 서버와 아직 없는 `services/runner` 구현은 이번 자동 배포의 완료 범위에 포함하지 않는다.
- 개발/운영은 포트·컨테이너·파일·DB를 분리하지만 물리 서버를 공유한다. 같은 호스트의 포트가 달라도 쿠키는 격리되지 않는다. 자세한 제한은 ADR-0015를 따른다.
- 환경별 Compose 컨테이너 한 세트를 교체하므로 배포 중 짧은 중단·502 응답이 발생할 수 있다. 무중단 배포 구성은 아니다.
- Git에 PEM·PAT·DB 비밀번호·인증서 개인 키·Jenkins 관리자 자격 증명을 저장하지 않는다. 2026-11-14 보안 수정 요청에 따라 과거 관리자 암호 저장 예외를 폐기하고 암호를 교체했다. Git 이력의 과거 값도 더 이상 인증되지 않으며, 새 값은 저장소 밖 Windows DPAPI 파일과 제한된 ACL로 보호한다.

초기 배포 후 공개 공고 동기화를 실제 실행해 두 환경의 SQLite 원본 17,635건과 공개 API 공고 묶음 4,989건을 확인했다. Chrome 달력에서도 실제 공고를 확인했다. 중앙 DB 자격증명은 일회성 읽기 작업에만 전달하고 상시 AI 컨테이너에는 두지 않는다. 후속 동기화는 [운영 절차](operations.md)의 명령을 별도로 실행하며, 이 구성이 공고 수집 예약까지 설정한 것은 아니다.

2026-10-26 후속 개발 운영은 [EC2 공고 공급 안내](../../infra/scheduler/README.md)를 따른다. 개발 수집을 명시적으로 활성화한 DB는 기존 공유 DB pull로 덮어쓰지 못한다. 예약 실행과 상태 점검 코드는 develop 배포에 포함되며 운영 사이트의 공유 DB 작성자는 별도 범위다.

## 팀원이 사용하는 순서

일반 기능은 최신 `develop`에서 작업 브랜치를 만들어 MR로 반영한다. 개발 환경에서 실제 변경을 확인한 뒤 `develop` → `master` MR을 작성하고 운영 반영 권한과 필수 검사를 확인해 병합한다. 팀원 승인은 필수가 아니다([ADR-0058](../adr/0058-optional-peer-approval.md)). 두 환경 모두 CI가 실패하면 해당 새 버전 배포가 진행되지 않아야 하며, 배포 후 상태 확인 실패는 실패로 보고하고 이전 버전 복구 결과를 확인한다.

현재 제품 기능에 시험 응답이나 미구현 화면이 남아 있으면 인프라 배포 성공과 별도로 관리한다. 자동 배포 성공을 실제 지원서 제출·AI 추론·모든 개인 자료 저장 성공으로 표시하지 않는다.
