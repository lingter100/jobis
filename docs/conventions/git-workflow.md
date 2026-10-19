# Git 워크플로 (Git Flow)

## 브랜치

| 브랜치 | 분기 원본 | 병합 대상 | 용도 |
| --- | --- | --- | --- |
| `master` | — | — | 배포된(배포 가능한) 코드. 태그 `vX.Y.Z`로 버전 표시 |
| `develop` | `master` | — | 다음 릴리스를 위한 통합 브랜치. 모든 기능 개발의 기준 |
| `feature/*` | `develop` | `develop` | 기능 개발, 문서, 설정 등 모든 일반 작업 |
| `bugfix/*` | `develop` | `develop` | 아직 배포되지 않은 코드의 버그 수정 |
| `release/vX.Y.Z` | `develop` | `master` + `develop` | 릴리스 준비 (버전 표기, QA 중 수정만 허용) |
| `hotfix/vX.Y.Z` | `master` | `master` + `develop` | 배포된 코드의 긴급 수정 |

`master`, `develop`에는 **직접 커밋·푸시하지 않습니다.** 모든 변경은 Merge Request(MR)로 병합합니다.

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
git switch develop && git pull
git switch -c feature/S15P31B103-42-job-crawler
# 작업 + 커밋 (커밋 컨벤션 준수)
git push -u origin feature/S15P31B103-42-job-crawler
# GitLab에서 develop 대상으로 MR 생성
```

- 작업 중 `develop`이 앞서 나가면 `git rebase develop`으로 따라갑니다. (이미 리뷰가 시작된 브랜치는 `git merge develop`도 허용)
- 하나의 MR은 하나의 목적만 다룹니다. 400줄 이상 변경이면 쪼갤 수 있는지 먼저 검토합니다.

### 릴리스

1. `develop`에서 `release/vX.Y.Z` 생성
2. 버전 표기 변경, QA 중 발견한 버그만 수정
3. `master` 대상 MR → 병합 후 `master`에 태그 `vX.Y.Z`
4. `master` → `develop` 역병합 MR (릴리스 중 수정 사항 반영)

### 핫픽스

1. `master`에서 `hotfix/vX.Y.Z` 생성 (패치 버전 +1)
2. `master` 대상 MR → 병합 후 태그
3. `master` → `develop` 역병합 MR

## Merge Request 규칙

| 항목 | 규칙 |
| --- | --- |
| MR 제목 | [커밋 컨벤션](commit-convention.md) 형식 그대로. 예) `feat(api): 회원 가입 API 구현` |
| 병합 방식 | `feature/*`, `bugfix/*` → `develop`: **Squash merge** (MR 제목이 최종 커밋 메시지) |
|  | `release/*`, `hotfix/*` → `master`, 역병합: **Merge commit** (squash 금지) |
| 리뷰 | 최소 1명 승인 후 병합 |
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

GitLab 쪽에서도 `master`·`develop`을 Protected branch로 설정해 MR로만 병합되게 합니다.
