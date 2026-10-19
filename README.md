# S15P31B103

> 채용공고 수집부터 자소서 작성·관리, 지원서 자동 입력·제출까지 연결하는 AI 자소서 올인원 프로젝트

팀원들이 실제로 사용할 수 있을 정도의 완성도를 갖추고, 일반 사용자도 이용할 수 있는 서비스를 목표로 합니다.

현재는 기획과 초기 기술 검토 단계입니다. 아래 기능은 개발 목표이며, 구현 완료를 의미하지 않습니다.

## 프로젝트 방향

- **공고 수집:** 채용공고를 가져오는 과정에 신기술을 적용하는 것을 핵심 기술 과제로 삼습니다.
- **자소서 작성·관리:** 공고 분석과 AI 작성 기능을 제공하고, 자소서를 쉽고 편하게 저장·수정할 수 있도록 합니다.
- **지원 자동화:** 지원 사이트의 자동 입력과 제출을 필수 기능에 포함합니다.
- **수익화:** 컨설팅을 통한 수익화를 추진합니다.

```text
채용공고 수집·분석 → 자소서 작성·저장·수정 → 지원서 자동 입력·제출
```

## 개발 형태

| 항목 | 방향 |
| --- | --- |
| 우선 개발 플랫폼 | 웹사이트 먼저 개발 |
| 후속 개발 | 웹 화면을 재사용해 데스크톱 앱으로 패키징하고 PC 자동 지원 기능 연결 |
| 공통 구조 | 웹·앱의 화면 코드 공유, 별도 서버의 공통 API 사용 |
| 데스크톱 프레임워크 | Tauri 또는 Electron 검토 |
| 팀명·서비스명 | 미정 |

웹사이트에서 공고 검색·분석과 자소서 작성·관리 기능을 먼저 개발합니다. 이후 데스크톱 앱에 사용자 PC의 파일·브라우저 조작 기능을 추가해 지원서 자동 입력·첨부·제출까지 연결합니다. 지원 자동화는 필수 범위이며, 데스크톱 패키징과 별도로 구현·검증합니다.

## 저장소 구조

```text
apps/
  web/          웹·데스크톱 공통 화면 (Next.js 추천)
  desktop/      데스크톱 셸 + PC 자동화 연동 (Tauri/Electron, 후속)
services/
  api/          비즈니스 API (Spring Boot 추천)
  ai/           AI 처리·공고 수집 (FastAPI 추천)
infra/          로컬 개발 환경, 배포 설정
docs/           기획 · conventions/ 컨벤션 · adr/ 결정 기록
.githooks/      커밋·브랜치 규칙 검사 hook
AGENTS.md       AI 도구 공통 작업 지침 (CLAUDE.md가 불러옴)
```

구조 결정 배경은 [ADR-0001](docs/adr/0001-monorepo-structure.md)에 있습니다.

## 개발 환경 준비

clone 후 **1회** 실행합니다. (Windows는 Git Bash)

```bash
sh scripts/setup-hooks.sh                 # 커밋 메시지·브랜치 규칙 hook 활성화
cp .env.example .env                      # 로컬 환경 변수
docker compose --env-file .env -f infra/local/docker-compose.yml up -d   # PostgreSQL·Redis
```

## 협업 규칙

| 문서 | 내용 |
| --- | --- |
| [Git 워크플로](docs/conventions/git-workflow.md) | Git Flow 브랜치 전략, MR 규칙, 버전 |
| [커밋 컨벤션](docs/conventions/commit-convention.md) | `type(scope): 제목` 형식 |
| [코드 스타일](docs/conventions/code-style.md) | 언어별 포맷터·네이밍 |
| [ADR](docs/adr/README.md) | 기술 결정 기록 |
| [AI 작업 지침](AGENTS.md) | Claude Code·Codex 공통 규칙 |

## 문서

| 문서 | 내용 |
| --- | --- |
| [문서 안내](docs/README.md) | 문서 구성과 결정 상태 |
| [프로젝트 개요](docs/project-overview.md) | 목표, 핵심 기능, 수익화, 개발 순서 |
| [기술 검토](docs/technical-review.md) | 구현 가능성에 대한 초기 검토, AI 활용 방식, 예상 비용 |
| [기술 스택](docs/tech-stack.md) | 분야별 추천 기술과 용도 |

## 역할 분담

| 이름 | 담당 |
| --- | --- |
| 성동현 | 백엔드, 인프라, AI |
| 윤홍준 | AI, 인프라 |
| 김태민 | AI |
| 김영빈 | 프론트엔드 |
| 손현정 | AI, 프론트엔드 |
| 윤선민 | 백엔드 |

## 저장소

[SSAFY GitLab](https://lab.ssafy.com/s15-final/S15P31B103)

## 프로젝트 관리

[Jira 보드](https://ssafy.atlassian.net/jira/software/c/projects/S15P31B103/boards/16663)
