# Jobis · S15P31B103

> 채용공고 수집부터 자소서 작성·관리, 지원서 자동 입력·제출까지 연결하는 AI 자소서 올인원 프로젝트

팀원들이 실제로 사용할 수 있을 정도의 완성도를 갖추고, 일반 사용자도 이용할 수 있는 서비스를 목표로 합니다.

현재는 클론 와이어프레임을 바탕으로 일반 기능을 연결하는 단계입니다. 자체 이메일·비밀번호와 Google OIDC 회원가입·로그인은 웹·API까지 구현했으며, 다른 화면의 실제 API 연결은 진행 중입니다. 최신 범위는 [요구사항 v0.8](docs/requirements.md), 구조는 [시스템 설계서](docs/system-design.md)를 따릅니다.

## 프로젝트 방향

- **공고 수집:** 공개 출처에서 자동 발견·수집·정규화·게시·갱신합니다. 정상 공고를 건별로 수작업 등록하지 않습니다.
- **자소서 작성·관리:** 공고 분석과 AI 작성 기능을 제공하고, 자소서를 쉽고 편하게 저장·수정할 수 있도록 합니다.
- **지원 자동화:** 서버의 자동 지원 실행기에서 입력·첨부·임시 저장을 수행하고, 최종 확인·승인 후 제출과 접수 근거를 확인합니다. 로그인·본인인증은 원격 화면에서 사용자가 처리합니다.
- **자료·AI:** 개인 자료와 지원 상태 원본은 중앙 MySQL·비공개 파일 저장소에서 관리합니다. 채용 사이트 세션은 실행기에 암호화 보관합니다(비밀번호 미저장). 제공받는 SSAFY 공용 GPU의 오픈소스 모델을 사용하며 사람 상담·결제·모바일은 초기 범위에서 제외합니다.

```text
채용공고 수집·분석 → 자소서 작성·저장·수정 → 지원서 자동 입력·제출
```

## 개발 형태

| 항목 | 방향 |
| --- | --- |
| 우선 개발 플랫폼 | 웹사이트 먼저 개발 |
| 자동 지원 실행 | EC2의 실행기(Playwright)에서 채용 사이트 조작, 사용자는 웹의 원격 화면으로 개입 ([ADR-0010](docs/adr/0010-web-first-server-auto-apply.md)) |
| 공통 구조 | 웹·앱의 화면 코드 공유, 별도 서버의 공통 API 사용 |
| 데스크톱 프레임워크 | Electron + TypeScript, Windows 11 x64 (웹 완성 후 전환 단계) |
| 서버·지출 | 제공 EC2·별도 제공 DB·SSAFY 공용 GPU. 추가 지출 0원 |
| GPU 배정 전 | 일반 기능·계약·시험 AI 응답·고정 양식 자동화·평가 데이터 준비 |
| GPU 배정 후 | 실제 추론·기준 모델 평가·학습 비교·실제 지원 흐름 통합 |
| 서비스명 | Jobis |

기본 기능과 자동 지원을 웹으로 완성한 뒤 같은 화면으로 데스크톱에 전환합니다. 웹 미리보기의 가상 자료와 실제 중앙 자료 저장을 구분합니다. 공개 공고와 개인 자료는 중앙 API에서 권한을 나눠 관리합니다. EC2와 제공 Azure MySQL 8.0.46의 TLS 접속·팀 스키마 권한을 확인했습니다. 사용자 승인에 따라 개발 DB는 제공 EC2 내부 MySQL, 운영 DB는 기존 Azure MySQL로 분리합니다([ADR-0016](docs/adr/0016-ec2-development-mysql.md)). 실제 DB 초기화·Jenkins·배포 상태는 [CI/CD 검증 기록](docs/cicd/verification.md)에서 확인합니다. DB 백업·마이그레이션·복구는 해당 검증 기록을 따릅니다. GPU는 2026-10-22 Device0 H200 NVL 배정·기본 환경을 확인했으며, 공유 한도·서비스 호출 경로·모델 실행은 미확인입니다. [GPU 배정 후 AI 개발 계획](docs/ai-gpu-development-plan.md)에 모델 후보와 학습·평가 순서를 정리했습니다.

## 저장소 구조

```text
apps/
  web/          웹·데스크톱 공통 화면 (Next.js 정적 빌드)
  desktop/      Electron 셸 (웹 완성 후 전환 단계)
services/
  api/          비즈니스 API (Spring Boot)
  ai/           AI 워크플로·모델·공고 수집 (Python/FastAPI)
  runner/       자동 지원 실행기 (예정, ADR-0011)
infra/          로컬 개발 환경, 배포 설정
docs/           기획 · conventions/ 컨벤션 · adr/ 결정 기록
.githooks/      커밋·브랜치 규칙 검사 hook
AGENTS.md       AI 도구 공통 작업 지침 (CLAUDE.md가 불러옴)
```

기존 모노레포의 모듈·통신 경계는 [ADR-0007](docs/adr/0007-central-storage-and-pc-execution.md)에 있습니다. 서비스 README의 초기 추천보다 최신 명세·설계서를 우선합니다.

## 개발 환경 준비

clone 후 **1회** 실행합니다. (Windows는 Git Bash)

아래 Compose는 개발용 구성입니다. Redis 이미지가 포함되어 있어도 제품의 필수 의존성으로 채택됐다는 뜻은 아닙니다. 실제 비밀번호·토큰은 저장소에 올리지 않습니다.

```bash
sh scripts/setup-hooks.sh                 # 커밋 메시지·브랜치 규칙 hook 활성화
cp .env.example .env                      # 로컬 환경 변수
docker compose --env-file .env -f infra/local/docker-compose.yml up -d   # MySQL (Redis는 선택 profile)
```

## 협업 규칙

| 문서 | 내용 |
| --- | --- |
| [GPU 배정 전 6인 작업 분담](docs/team-work-allocation.md) | 첫 작업, 수정 경로·공용 파일 소유자, 계약 작성과 인계 |
| [AI 작업 방식](docs/conventions/ai-workflow.md) | Claude 또는 Codex 하나로 작업하는 복사용 프롬프트·리뷰·검증 절차 |
| [Git 워크플로](docs/conventions/git-workflow.md) | develop 개발 통합·master 운영 반영, MR·자동 배포 규칙 |
| [커밋 컨벤션](docs/conventions/commit-convention.md) | `type(scope): 제목` 형식 |
| [코드 스타일](docs/conventions/code-style.md) | 언어별 포맷터·네이밍 |
| [ADR](docs/adr/README.md) | 기술 결정 기록 |
| [AI 작업 지침](AGENTS.md) | Claude Code·Codex 공통 규칙 |

## 문서

| 문서 | 내용 |
| --- | --- |
| [문서 안내](docs/README.md) | 문서 구성과 결정 상태 |
| [요구사항 명세서](docs/requirements.md) | 기능 범위·완료 조건·인수 시나리오·구현 기준과 결정 사항 |
| [시스템 설계서](docs/system-design.md) | 데이터·통신·작업 상태·복구·요구사항 연결 |
| [공고 수집부터 제출까지의 재설계](docs/jobis-workflow-redesign.md) | AI 공고 수집 → 공고 추천 → 자소서 초안 작성·첨삭 → 제출자동화의 연결 구조와 구현 순서 |
| [기술 스택](docs/tech-stack.md) | 선택 기술과 실제 자원 확인 상태 |
| [CI/CD 운영 문서](docs/cicd/README.md) | Jenkins·GitLab·서버 구성, 배포·복구·변경·검증 기록 |

## 서비스 접속 주소

2026-10-22 사용자 안내 기준이며 [CI/CD 환경 구성](docs/cicd/README.md#환경)과 일치합니다.

| 대상 | 브랜치 | 주소·용도 |
| --- | --- | --- |
| 개발 사이트 | `develop` | [개발 사이트 열기](https://k15b103.p.ssafy.io:28443) · 개발 기능 확인 |
| 운영 사이트 | `master` | [운영 사이트 열기](https://k15b103.p.ssafy.io:18443) · 운영 서비스 |
| Jenkins | `develop`·`master` | [Jenkins 열기](https://k15b103.p.ssafy.io:38443) · 관리·빌드·배포 로그 |

개발 기능의 브라우저 검증은 개발 사이트를 기준으로 진행합니다. 배포된 커밋·검증 결과는 [CI/CD 검증 기록](docs/cicd/verification.md)에서 확인합니다.

## 역할 분담

| 이름 | 담당 |
| --- | --- |
| 성동현 | Electron·PC 세션·journal·IPC·승인 검증, 공통 지침 통합 |
| 윤홍준 | 자동 공고 수집·정규화·인프라·CI |
| 김태민 | PC 자동화 실행기·AI 계약·시험 응답·평가 데이터 |
| 김영빈 | 공고 등 공개 화면·공용 UI·프런트 공통 설정 |
| 손현정 | 경험·자소서·지원·계정 등 개인 화면 |
| 윤선민 | Spring API·중앙 DB·개인 자료/파일·실행/승인 원장·공고 API |

GPU 배정 전 기준이며 자세한 수정 경로와 제외 범위는 [작업 분담](docs/team-work-allocation.md)을 따릅니다. 팀원은 Claude 또는 Codex 중 하나를 사용합니다. AI 자체 리뷰·검증 후 일반 작업은 develop 대상 MR로 개발 환경에 반영하고, 검증한 develop을 master 대상 MR로 운영에 반영합니다. 팀원 승인은 필수가 아니며 해당 작업의 병합 권한과 필수 검사를 확인합니다([ADR-0058](docs/adr/0058-optional-peer-approval.md)).

## 저장소

[SSAFY GitLab](https://lab.ssafy.com/s15-final/S15P31B103)

## 프로젝트 관리

[Jira 보드](https://ssafy.atlassian.net/jira/software/c/projects/S15P31B103/boards/16663)
