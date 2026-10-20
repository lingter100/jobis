# Git 워크플로

## 현재 적용 기준

2026-10-20 기준, 사용자 결정에 따라 **최신 `master`에서 작업 브랜치를 만들고 `master` 대상 MR로 병합**한다. 아직 `develop`은 만들거나 사용하지 않는다. 서버 배정만으로 브랜치 전략을 자동 변경하지 않으며, 팀이 전환을 정하면 이 문서·AGENTS.md·Claude 전용 지침·MR 템플릿을 함께 변경한다.

## 브랜치

| 브랜치 | 분기 원본 | 병합 대상 | 용도 |
| --- | --- | --- | --- |
| `master` | — | — | 현재 통합 기준. 병합만으로 배포·공개 준비 완료를 뜻하지 않음 |
| `feature/*` | 최신 `origin/master` | `master` | 기능 개발, 문서, 설정 등 일반 작업 |
| `bugfix/*` | 최신 `origin/master` | `master` | 버그 수정 |
| `release/vX.Y.Z` | 최신 `origin/master` | `master` | 릴리스를 진행하기로 했을 때만 생성 |
| `hotfix/vX.Y.Z` | 최신 `origin/master` | `master` | 배포된 버전의 긴급 수정 시 생성 |

`master`에는 **직접 커밋·푸시하지 않는다.** 모든 변경은 MR로 병합한다. 기존 hook의 `develop` 직접 커밋·푸시 금지도 유지한다.

## 브랜치 이름

```
<종류>/<Jira키>-<짧은-설명>      예) feature/S15P31B103-42-job-crawler
<종류>/<짧은-설명>               예) feature/local-infra   (Jira 이슈가 없을 때)
release/v<버전>                   예) release/v0.1.0
hotfix/v<버전>                    예) hotfix/v0.1.1
```

- 종류: `feature`, `bugfix`, `release`, `hotfix`
- 설명: 영어 소문자 kebab-case, 3~5단어 이내
- Jira 이슈가 있으면 키를 넣습니다. Jira에서 브랜치·커밋이 이슈에 자동 연결됩니다.

## 작업 흐름

### 기능 개발

```bash
git status --short
# 미커밋 변경이 없는지 확인 후 진행
git fetch origin
git switch -c feature/S15P31B103-42-job-crawler origin/master
# 작업 + 커밋 (커밋 컨벤션 준수)
git push -u origin feature/S15P31B103-42-job-crawler
# GitLab에서 master 대상으로 MR 생성
```

- 위 Jira 키는 예시다. 실제 담당 이슈 번호를 사용한다.
- 기존 작업 브랜치는 그대로 이어 간다. 새 작업을 시작하려고 기존 변경을 자동 삭제·덮어쓰기하지 않는다.
- `origin/master`가 앞서 나가면 fetch 후 작업 브랜치에서 반영한다. 미공유 커밋은 rebase 가능하며, 이미 push하거나 리뷰 중인 브랜치는 merge를 기본으로 해 이력을 보존한다. 임의 force push 금지.
- 하나의 MR은 하나의 목적만 다룹니다. 400줄 이상 변경이면 쪼갤 수 있는지 먼저 검토합니다.
- 구현 후 AI 자체 리뷰와 관련 검증을 수행한다. 절차는 [AI 작업 방식](ai-workflow.md)을 따른다.

### 릴리스

1. 팀이 릴리스를 결정하면 최신 `origin/master`에서 `release/vX.Y.Z` 생성
2. 버전 표기 변경, QA 중 발견한 버그만 수정
3. `master` 대상 MR → 병합 후 `master`에 태그 `vX.Y.Z`
4. 현재 단계에서는 `develop` 역병합 없음. 태그 생성·배포는 해당 요청과 승인 범위에서만 수행

### 핫픽스

1. `master`에서 `hotfix/vX.Y.Z` 생성 (패치 버전 +1)
2. `master` 대상 MR → 병합 후 태그
3. 현재 단계에서는 `develop` 역병합 없음

## Merge Request 규칙

| 항목 | 규칙 |
| --- | --- |
| MR 제목 | [커밋 컨벤션](commit-convention.md) 형식 그대로. 예) `feat(api): 회원 가입 API 구현` |
| 병합 방식 | `feature/*`, `bugfix/*` → `master`: **Squash merge** (MR 제목이 최종 커밋 메시지) |
|  | `release/*`, `hotfix/*` → `master`: **Merge commit** (squash 금지) |
| 리뷰 | AI 자체 리뷰 결과·수정·검증 기록 후 최소 팀원 1명 승인. 자체 리뷰가 팀원 승인을 대체하지 않음 |
| 병합 권한 | MR 생성 요청과 병합 요청을 구분. 명시적 병합 요청 또는 팀 병합 권한 없이 AI가 자동 병합하지 않음 |
| 병합 후 | 원격 소스 브랜치 삭제 |
| 본문 | [MR 템플릿](../../.gitlab/merge_request_templates/Default.md) 작성 |

## 버전 규칙

[SemVer](https://semver.org/lang/ko/) `MAJOR.MINOR.PATCH`를 사용합니다. 정식 출시 전에는 `0.x.y`로 시작합니다.

- `MINOR`: 기능 추가 릴리스 (스프린트 단위 릴리스 권장)
- `PATCH`: 핫픽스

## 저장소에서 강제하는 규칙

`scripts/setup-hooks.sh` 실행 후 Git hook이 다음을 검사합니다. ([설치 방법](../../README.md#개발-환경-준비))

| hook | 검사 |
| --- | --- |
| `commit-msg` | 커밋 메시지 형식 |
| `pre-commit` | `master`·`develop` 직접 커밋 차단 |
| `pre-push` | 브랜치 이름 형식, `master`·`develop` 직접 푸시 차단 |

GitLab의 `master` 보호와 승인 규칙은 운영 담당자가 확인·설정한다. 이 문서와 로컬 hook만으로 원격 보호가 설정됐다고 간주하지 않는다. 경로 소유권·AI 리뷰 수행 여부는 현재 hook의 검사 대상이 아니며 MR에서 확인한다.
