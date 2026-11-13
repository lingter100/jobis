# Jobis · S15P31B103

> 채용공고 수집부터 자소서 작성·관리, 지원서 자동 입력·제출까지 연결하는 AI 자소서 올인원 프로젝트

팀원들이 실제로 사용할 수 있을 정도의 완성도를 갖추고, 일반 사용자도 이용할 수 있는 서비스를 목표로 합니다.

웹을 주 화면으로 사용하며 공고 수집·조회, 회원 자료, 자소서 작성과 PC 연결 기능을 개발합니다. 현재 범위와 완료 조건은 [요구사항](docs/requirements.md), 구조는 [시스템 설계서](docs/system-design.md), 기능별 검증 이력은 [작업 기록](docs/records/README.md)을 따릅니다. 이 소개는 2026-11-12 저장소 기준이며, 배포 상태나 모든 사이트의 지원 성공을 보증하지 않습니다.

## 프로젝트 방향

- **공고 수집:** 공개 출처에서 자동 발견·수집·정규화·게시·갱신합니다. 정상 공고를 건별로 수작업 등록하지 않습니다.
- **자소서 작성·관리:** 공고 분석과 AI 작성 기능을 제공하고, 자소서를 쉽고 편하게 저장·수정할 수 있도록 합니다.
- **지원 자동화:** 웹에서 작업과 승인 자료를 관리하고, 연결된 사용자 PC 앱에서 채용 사이트의 문항 조회·입력·첨부·임시 저장을 실행합니다. 로그인·본인인증은 사용자 PC에서 처리합니다. 지원 사이트별 검증과 최종 제출은 별도 완료 조건입니다([PC 실행 계약](docs/contracts/pc-input-jobs.md)).
- **자료·AI:** 개인 자료와 지원 상태 원본은 중앙 MySQL·비공개 파일 저장소에서 관리하고, 채용 사이트 세션은 PC에 보호 보관합니다. 공고 분석·추천은 공용 GPU 모델을 사용하며, 자소서 초안·첨삭은 [SSAFY GMS의 gpt-5.4-nano](docs/contracts/cover-letter-ai.md)를 사용합니다. 멤버십 결제는 [테스트 결제](docs/contracts/membership.md)이며 실제 대금 결제·사람 상담은 제공 범위에 포함하지 않습니다.

```text
채용공고 수집·분석 → 공고 추천 → 실제 문항 확인·자소서 작성 → PC 입력·임시 저장
```

## 개발 형태

| 항목 | 방향 |
| --- | --- |
| 우선 개발 플랫폼 | 웹사이트 먼저 개발 |
| 자동 지원 실행 | 연결된 사용자 PC에서 브라우저 조작·세션 보관. 중앙 API가 작업·자료·승인 상태 관리 ([PC 전환 계획](docs/local-app-transition.md)) |
| 공통 구조 | 웹·앱의 화면 코드 공유, 별도 서버의 공통 API 사용 |
| 데스크톱 프레임워크 | Electron + TypeScript, Windows 연결 앱. 웹과 공통 화면을 사용하며 설치·연결·사이트별 실행을 따로 검증 |
| 서버·지출 | 제공 EC2·별도 제공 DB·SSAFY 공용 GPU. 추가 지출 0원 |
| 공고 분석 | EC2 수집 → GPU 일일 분석 작업자 → 저장 결과 조회. v3 일일 경로와 v4 별도 배치 구분 ([운영 안내](docs/collection/operations.md)) |
| 검증 기준 | 모델 실행·구조 검증·의미 정확도·게시 가능·실제 지원 성공을 각각 구분 |
| 서비스명 | Jobis |

웹을 주 화면으로 유지하고 사용자 PC 연결 앱을 함께 제공합니다. 기존 서버 실행기는 전환 검증 전까지 보존합니다. 웹 미리보기의 가상 자료와 실제 중앙 자료 저장을 구분합니다. 공개 공고와 개인 자료는 중앙 API에서 권한을 나눠 관리합니다. EC2와 제공 Azure MySQL 8.0.46의 TLS 접속·팀 스키마 권한을 확인했습니다. 사용자 승인에 따라 개발 DB는 제공 EC2 내부 MySQL, 운영 DB는 기존 Azure MySQL로 분리합니다([ADR-0016](docs/adr/0016-ec2-development-mysql.md)). 실제 DB 초기화·Jenkins·배포 상태는 [CI/CD 검증 기록](docs/cicd/verification.md)에서 확인합니다. DB 백업·마이그레이션·복구는 해당 검증 기록을 따릅니다. GPU 배정 이후의 모델 실측은 [실험 기록](docs/records/README.md), 현재 저장소의 수집·추론·저장 경로는 [운영 안내](docs/collection/operations.md)에서 확인합니다. [초기 GPU 개발 계획](docs/ai-gpu-development-plan.md)의 후보·가설과 현재 서비스 설정을 구분합니다.

## 저장소 구조

```text
apps/
  web/          웹·데스크톱 공통 화면 (Next.js 정적 빌드)
  desktop/      Windows PC 연결 앱 (Electron)
services/
  api/          비즈니스 API (Spring Boot)
  ai/           AI 워크플로·모델·공고 수집 (Python/FastAPI)
  runner/       기존 서버 실행기·사이트 자동화 코드 (PC 전환 중 보존)
infra/          로컬 개발 환경, 배포 설정
docs/           기획 · conventions/ 컨벤션 · adr/ 결정 기록
.githooks/      커밋·브랜치 규칙 검사 hook
AGENTS.md       AI 도구 공통 작업 지침 (CLAUDE.md가 불러옴)
```

중앙 저장 경계는 [ADR-0007](docs/adr/0007-central-storage-and-pc-execution.md), 현재 웹·PC 실행 경계는 [PC 전환 계획](docs/local-app-transition.md)에 있습니다. 서비스 README의 초기 추천보다 최신 명세·설계서를 우선합니다.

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
| [자율 업무 선택과 협업](docs/team-work-allocation.md) | Jira에서 업무 선택, 중복 작업·충돌 확인, 계약 작성과 인계 |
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
| [공고 수집·분석 운영 안내](docs/collection/operations.md) | 수집 위치, 일일 8B 분석, v4 별도 배치, 저장·조회·장애 확인 |
| [CI/CD 운영 문서](docs/cicd/README.md) | Jenkins·GitLab·서버 구성, 배포·복구·변경·검증 기록 |

## 서비스 접속 주소

2026-10-22 사용자 안내 기준이며 [CI/CD 환경 구성](docs/cicd/README.md#환경)과 일치합니다.

| 대상 | 브랜치 | 주소·용도 |
| --- | --- | --- |
| 개발 사이트 | `develop` | [개발 사이트 열기](https://k15b103.p.ssafy.io:28443) · 개발 기능 확인 |
| 운영 사이트 | `master` | [운영 사이트 열기](https://k15b103.p.ssafy.io:18443) · 운영 서비스 |
| Jenkins | `develop`·`master` | [Jenkins 열기](https://k15b103.p.ssafy.io:38443) · 관리·빌드·배포 로그 |

개발 기능의 브라우저 검증은 개발 사이트를 기준으로 진행합니다. 배포된 커밋·검증 결과는 [CI/CD 검증 기록](docs/cicd/verification.md)에서 확인합니다.

## 업무 진행 방식

팀원별 고정 담당과 파일 소유권을 두지 않습니다. 각자 Jira에서 필요한 일을 선택하고 해당 업무의 담당자로 등록해 진행합니다. 착수 전에 관련 브랜치·MR을 확인하고, 진행 중인 작업과 겹치면 변경 범위와 순서를 맞춥니다. 상세 기준은 [자율 업무 선택과 협업](docs/team-work-allocation.md)을 따릅니다.

팀원은 Claude 또는 Codex 중 하나를 사용합니다. AI 자체 리뷰·검증 후 일반 작업은 develop 대상 MR로 개발 환경에 반영하고, 검증한 develop을 master 대상 MR로 운영에 반영합니다. 팀원 승인은 필수가 아니며 해당 작업의 병합 권한과 필수 검사를 확인합니다([ADR-0058](docs/adr/0058-optional-peer-approval.md)).

## 저장소

[SSAFY GitLab](https://lab.ssafy.com/s15-final/S15P31B103)

## 프로젝트 관리

[Jira 보드](https://ssafy.atlassian.net/jira/software/c/projects/S15P31B103/boards/16663)
