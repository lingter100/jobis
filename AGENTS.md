# AI 에이전트 작업 지침

이 저장소에서 작업하는 모든 AI 코딩 도구(Claude Code, Codex 등)가 따르는 규칙입니다. 사람도 같은 규칙을 따릅니다.
`CLAUDE.md`는 이 파일을 불러오기만 하므로, **규칙 변경은 이 파일에서만** 합니다.

## 프로젝트

채용공고 수집·분석 → 자소서 작성·관리 → 지원서 자동 입력·제출까지 연결하는 AI 자소서 서비스. 기본 기능과 자동 지원을 웹으로 먼저 완성하고, 이후 웹 화면을 재사용해 데스크톱 앱으로 전환합니다.
현재 기준: `docs/requirements.md` → `docs/system-design.md` · 기술: `docs/tech-stack.md` · 결정 기록: `docs/adr/`

개인 자료·지원 상태·승인 원본은 중앙 MySQL과 비공개 파일 저장소에서 관리합니다. 자동 지원은 EC2의 실행기(`services/runner`)가 담당하며, 채용 사이트 세션은 실행기에 암호화 보관합니다. 저장 경계는 ADR-0007, 실행 위치는 ADR-0010·0011을 따릅니다. 제공 EC2·별도 제공 DB·미배정 SSAFY 공용 GPU를 사용하며 추가 지출은 없습니다. GPU 배정 전에는 일반 기능·시험 양식·AI 계약과 평가 자료를 준비합니다. 상용 AI API·사용자 AI 구독 연결을 구현하지 않습니다.

개발·운영 DB 서버·계정은 분리합니다. 운영은 제공 Azure MySQL, 개발은 제공 EC2 내부 MySQL을 사용하며 개발 DB 포트를 외부에 공개하지 않습니다. ADR-0018의 사용자 승인에 따라 최초 운영 자료를 개발로 복사하고, 이후 master 배포마다 개발 DB 전체 스냅샷으로 운영 DB를 교체합니다. 운영에만 있는 데이터도 삭제되는 정책이며, 사전 백업·복원 시험·실패 복구를 생략하지 않습니다.

## 역할과 AI 작업

- 시작 전에 `docs/team-work-allocation.md`에서 본인 담당 경로와 공용 파일 소유자를 확인합니다. 상세 절차·복사용 프롬프트는 `docs/conventions/ai-workflow.md`를 따릅니다.
- 팀원은 Claude 또는 Codex **하나**를 선택합니다. 구현 → AI 자체 리뷰·수정 → 관련 검증을 수행하며, 자체 리뷰를 독립 리뷰나 팀원 승인으로 표시하지 않습니다.
- 담당 밖 변경은 파일·이유·입출력 예시로 요청합니다. 공용 설정·의존성·잠금 파일을 임의 수정하거나 전체 포맷 변경을 섞지 않습니다. 사용자가 명시한 공통 정리 범위는 해당 작업의 예외로 기록합니다.
- 실제 저장·API 연결·모델 추론·접수 성공과 시험 구현을 구분합니다. 경로 소유권은 문서 규칙이며 현재 CI로 강제하지 않습니다.

## 디렉터리

| 경로 | 내용 | 커밋 scope |
| --- | --- | --- |
| `apps/web` | 웹·데스크톱 공통 화면 | `web` |
| `apps/desktop` | 데스크톱 셸 (웹 완성 후 전환 단계) | `desktop` |
| `services/api` | 비즈니스 API | `api` |
| `services/ai` | AI 처리, 공고 수집 | `ai` |
| `services/runner` | 자동 지원 실행기 (ADR-0011, 폴더는 구현 시작 시 생성) | 코드 작업 시작 시 결정 |
| `infra/` | 로컬 개발 환경, 배포 | `infra` |
| 루트 설정, `.githooks`, AI 지침, `docs/conventions`, `docs/adr` | 저장소 공통 | `repo` |
| `docs/` 기획 문서, 발표·제출 자료 | 기획 | `project` |

`apps/web`은 데스크톱 정적 패키징을 위해 SSR·Server Actions·요청 기반 Route Handlers를 쓰지 않습니다. 서버 처리는 `services/*` API로 둡니다.

## 브랜치 (develop 개발·master 운영)

상세: `docs/conventions/git-workflow.md`

- `master`, `develop`에 **직접 커밋·푸시 금지.** 작업 시작 시 현재 브랜치가 둘 중 하나면 먼저 작업 브랜치를 만듭니다.
- 2026-10-22 사용자의 Jenkins CI/CD 전환 요청에 따라 일반 작업은 최신 `origin/develop`에서 분기하고 MR도 `develop`을 대상으로 합니다. 검증한 `develop`을 `master`에 병합하면 운영 배포합니다. 최초 CI/CD 작업 브랜치는 기존 `origin/master`에서 분기했으며, 이 작업도 `develop` 대상 MR로 먼저 검증한 뒤 `develop` → `master` MR로 운영에 반영합니다.
- `develop`·`master`의 변경은 각각 개발·운영 자동 배포를 시작하므로, CI/CD 파일·비밀 정보 접근·DB 마이그레이션을 함께 리뷰합니다. 실제 설정과 검증 상태는 `docs/cicd/verification.md`를 확인합니다.
- 이름: `feature/<설명>`, `feature/S15P31B103-<번호>-<설명>`, `bugfix/...`, `release/vX.Y.Z`, `hotfix/vX.Y.Z` — 설명은 영어 소문자 kebab-case
- 연결된 Jira 이슈가 있으면 확인한 번호를 브랜치 이름과 커밋 footer에 넣습니다. 번호를 임의로 만들지 않습니다.

## 커밋

상세: `docs/conventions/commit-convention.md` (`commit-msg` hook이 형식을 검사합니다)

```
<type>(<scope>): <한국어 명사형 제목>

<본문: 무엇을, 왜 — 필요할 때만>

Refs: S15P31B103-<번호>   ← Jira 이슈가 있을 때
```

- type: `feat` `fix` `docs` `style` `refactor` `perf` `test` `build` `ci` `chore` `revert`
- scope: `web` `desktop` `api` `ai` `infra` `repo` `project` 중 **하나** (필수)
- 제목은 `~ 구현/추가/수정/제거/개선/반영`처럼 명사형으로 끝내고 마침표 없이 50자 이내
- **영역(scope)이 다른 변경은 커밋을 나눕니다.** 리팩터링과 기능 추가도 나눕니다.
- 커밋 전 `git diff --staged`로 실제 변경을 확인하고, 그 내용 기준으로 type·scope·제목을 정합니다.
- `.env`, API 키, 인증서 등 비밀 정보는 절대 스테이징하지 않습니다. `git add -A` 대신 파일을 지정해 추가합니다.
- hook을 우회(`--no-verify`)하지 않습니다. 실패하면 메시지를 고칩니다.
- 사용자가 요청하지 않으면 push하지 않습니다.

## Merge Request

- MR 제목 = 커밋 컨벤션 형식 (squash merge 시 최종 커밋 메시지가 됩니다)
- 대상: 최초 CI/CD 전환을 포함한 일반 작업 → `develop`, 검증한 개발 버전의 운영 반영 → `master`. 핫픽스 절차는 Git 워크플로를 따릅니다.
- 본문은 `.gitlab/merge_request_templates/Default.md` 형식으로 작성합니다.
- AI 리뷰의 발견 사항·수정·검증·미실행 범위를 기록합니다. 병합 전 최소 팀원 1명 승인을 받습니다. MR 생성 요청만으로 병합하지 않습니다.

## ADR (결정 기록) — 자동으로 남기기

되돌리기 어려운 기술 결정이 **이번 작업에서 확정되면**, 사용자가 따로 요청하지 않아도 ADR을 작성합니다.

**작성해야 하는 경우**
- 프레임워크·라이브러리·DB·외부 서비스(AI 제공자, 결제, 인프라)를 새로 도입·교체·제거
- 모듈 경계, 디렉터리 구조, 서비스 간 통신 방식, 인증 방식 결정
- API 공통 규칙(에러 형식, 버저닝, 인증 헤더), DB 스키마 설계 원칙
- 여러 선택지를 비교한 끝에 하나를 고른 경우 (대화에서 비교·결정이 오갔다면 그 내용을 기록)
- `docs/tech-stack.md`의 "미정" 항목이 확정되는 경우

**작성하지 않는 경우:** 버그 수정, 단순 기능 구현, 리팩터링, 의존성 패치 버전 업데이트 등 쉽게 되돌릴 수 있는 변경

**절차**
1. `sh scripts/new-adr.sh "<한국어 제목>" <kebab-slug>`로 파일 생성 (번호·날짜·목록 자동 처리)
2. 배경 / 검토한 선택지 / 결정 / 결과를 채웁니다. 대화에서 나온 근거를 그대로 반영하고, 확인하지 않은 내용은 추측으로 채우지 않습니다.
3. 상태: 사용자가 결정을 명시적으로 확정했으면 `승인`, 아니면 `제안`. `docs/adr/README.md` 목록의 상태도 맞춥니다.
4. 기존 결정을 뒤집는 경우 기존 ADR은 수정하지 않고, 상태만 `대체됨 (ADR-NNNN)`으로 바꿉니다.
5. 관련 문서(`docs/tech-stack.md` 등)의 "미정" 표기를 갱신합니다.
6. 코드 변경과 별도 커밋: `docs(repo): ADR-NNNN <제목> 기록`
7. 결정이 애매하면 ADR을 쓰기 전에 사용자에게 결정 여부를 확인합니다.

## 작업 원칙

- 새 환경 변수는 `.env.example`에 함께 추가합니다.
- 코드 스타일: `docs/conventions/code-style.md`
- 문서·주석·커밋 메시지는 한국어, 코드 식별자는 영어로 씁니다.
