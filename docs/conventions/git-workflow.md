# Git 워크플로

## 현재 적용 기준

2026-10-22 사용자의 요청에 따라 **개발 통합은 `develop`, 운영 배포는 `master`**로 나눈다. Jenkins Multibranch Pipeline이 두 브랜치를 검사·빌드하고 해당 환경에 자동 배포한다. 결정은 [ADR-0015](../adr/0015-jenkins-dev-prod-cicd.md), 실제 설정·검증 상태는 [CI/CD 문서](../cicd/README.md)를 따른다.

`master`·`develop`에는 **직접 커밋·푸시하지 않는다.** 작업 브랜치의 MR과 자체 리뷰·관련 검증을 거친다. 2026-10-27 사용자 지시에 따라 팀원 승인은 필수 조건이 아니다([ADR-0058](../adr/0058-optional-peer-approval.md)). Jenkins의 배포 성공은 제품 전체 기능이나 GPU·자동 지원 실행기의 완성을 뜻하지 않는다.

2026-10-23 김태민의 본인 작업에 대해 사용자가 기능별 커밋·push·develop 병합까지 명시 지시하고 개별 push 요청을 기다리는 조건을 폐기했다. 이 범위는 MR 생성·병합·개발 자동 배포 결과 확인을 포함하며 추가 사용자 확인을 요구하지 않는다. 기능별 커밋은 squash 없이 보존한다. 원격 보호 브랜치·필수 검사는 우회하지 않고, 팀원 MR 및 master 병합에는 이 실행 권한을 적용하지 않는다.

## 브랜치

| 브랜치 | 분기 원본 | 병합 대상 | 용도 |
| --- | --- | --- | --- |
| `master` | — | — | 운영 환경 자동 배포 기준 |
| `develop` | 최초 생성 시 승인된 `master` | `master` | 개발 환경 자동 배포, 통합·시험 |
| `feature/*` | 최신 `origin/develop` | `develop` | 기능·문서·설정 일반 작업 |
| `bugfix/*` | 최신 `origin/develop` | `develop` | 개발 환경 버그 수정 |
| `release/vX.Y.Z` | 최신 `origin/develop` | `master` 및 `develop` | 별도 안정화가 필요한 릴리스 |
| `hotfix/vX.Y.Z` | 최신 `origin/master` | `master` 및 `develop` | 운영 긴급 수정 |

### 최초 전환

전환 작업 `feature/jenkins-cicd`는 `develop`이 없던 `origin/master`의 `e857f8a`에서 시작했고, GitLab의 `develop`도 같은 커밋에서 생성했다. 설정 변경을 **`develop` 대상 MR로 먼저 반영**하고 개발 환경 배포를 검증한다. 이후 `develop` → `master` MR을 별도의 운영 반영 권한에 따라 병합한다. 두 브랜치에 `Jenkinsfile`이 있고 보호·웹훅·실제 빌드와 배포를 확인한 뒤 전환 검증을 완료한다. 문서 변경이나 브랜치 생성만으로 전환 검증이 끝났다고 보고하지 않는다.

## 브랜치 이름

```text
<종류>/<Jira키>-<짧은-설명>      예) feature/S15P31B103-42-job-crawler
<종류>/<짧은-설명>               예) feature/local-infra (Jira 이슈가 없을 때)
release/v<버전>                   예) release/v0.1.0
hotfix/v<버전>                    예) hotfix/v0.1.1
```

- 종류는 `feature`, `bugfix`, `release`, `hotfix`를 사용한다.
- 설명은 영어 소문자 kebab-case, 3~5단어 이내로 쓴다.
- Jira 번호는 확인한 이슈만 사용하며 임의로 만들지 않는다.

## 작업 흐름

### 기능 개발

```bash
git status --short
# 미커밋 변경을 확인하고 보존한다
git fetch origin
git switch -c feature/S15P31B103-42-job-crawler origin/develop
# 구현·AI 자체 리뷰·관련 검증·영역별 커밋
git push -u origin feature/S15P31B103-42-job-crawler
# GitLab에서 develop 대상 MR 생성
```

예시 Jira 키는 실제 담당 이슈로 바꾼다. 기존 작업 브랜치는 변경을 확인하고 이어 간다. `origin/develop`이 앞서 나가면 fetch 후 반영하며, 미공유 커밋은 rebase 가능하고 이미 push하거나 리뷰 중인 브랜치는 merge를 기본으로 한다. 임의 force push는 하지 않는다.

한 MR은 한 목적을 다룬다. 400줄 이상이면 분리 가능성을 검토하되 배포 구성과 필수 서비스 설정처럼 함께 적용해야 하는 변경은 의존성을 기록한다. AI 자체 리뷰·검증 절차는 [AI 작업 방식](ai-workflow.md)을 따른다.

### 운영 반영

1. 개발 환경 배포와 기능·DB 변경을 검증한다.
2. `develop` → `master` MR을 생성하고 운영 영향·검증·복구 방법을 기록한다.
3. 운영 반영에 대한 별도의 실행 권한과 필수 검사를 확인해 병합한다. 팀원 승인은 필수가 아니다.
4. Jenkins의 `master` 빌드·운영 배포·상태 확인을 검증한다. 실패하면 빌드 로그와 배포 이력을 확인한다.
5. 필요할 때만 승인된 운영 커밋에 릴리스 태그를 만든다. 태그 push는 이 구성의 배포 트리거가 아니다.

### 별도 릴리스·핫픽스

릴리스 안정화 브랜치는 최신 `develop`, 핫픽스는 최신 `master`에서 분기한다. `master` 반영 후 동일 변경을 `develop`에도 MR로 반영한다. 두 브랜치의 공통 이력을 유지하기 위해 운영 반영·역병합은 squash하지 않는다. 운영 장애의 이미지 롤백과 코드 역전 커밋·DB 복구는 다른 작업이며 [복구 절차](../cicd/operations.md)를 따른다.

## Merge Request 규칙

| 항목 | 규칙 |
| --- | --- |
| 제목 | [커밋 컨벤션](commit-convention.md) 형식. 예: `feat(api): 회원 가입 API 구현` |
| 일반 작업 병합 | `feature/*`, `bugfix/*` → `develop`: squash merge, MR 제목이 최종 커밋 메시지 |
| 김태민 본인 작업 예외 | `feature/*`, `bugfix/*` → `develop`: 사용자 지시에 따라 기능별 커밋을 보존하는 merge commit, squash 금지 |
| 운영 반영 병합 | `develop`, `release/*`, `hotfix/*` → `master` 및 `master` → `develop`: merge commit, squash 금지 |
| 최초 전환 | `feature/jenkins-cicd` → `develop`: 영역별 커밋·ADR 이력을 보존하는 merge commit. 개발 검증 후 `develop` → `master` merge commit |
| 리뷰 | AI 자체 리뷰 결과·수정·관련 검증 기록 필수. 팀원 승인은 선택 사항이며 자체 리뷰를 독립 리뷰로 표시하지 않음 |
| 병합 권한 | MR 생성 요청만으로 자동 병합하지 않으며, 명시적 병합 요청 또는 팀 병합 권한 확인 |
| 병합 후 | 일회성 작업 브랜치 삭제. 장기 브랜치 `develop`·`master`는 삭제하지 않음 |
| 본문 | [MR 템플릿](../../.gitlab/merge_request_templates/Default.md) 사용 |

## 버전 규칙

[SemVer](https://semver.org/lang/ko/) `MAJOR.MINOR.PATCH`를 사용하며 정식 출시 전에는 `0.x.y`로 시작한다. `MINOR`는 기능 추가 릴리스, `PATCH`는 핫픽스다.

## 규칙의 적용 범위

`sh scripts/setup-hooks.sh` 실행 후 `commit-msg`는 커밋 형식을, `pre-commit`은 `master`·`develop` 직접 커밋을, `pre-push`는 브랜치 이름과 보호 브랜치 직접 push를 검사한다. hook을 우회하지 않는다.

GitLab에서는 두 장기 브랜치를 보호하고 일반 직접 push를 금지한다. 실제 보호 상태와 팀원 승인 기능의 적용 여부는 [검증 기록](../cicd/verification.md)에서 확인한다. 문서·로컬 hook의 존재를 원격 접근 제어가 설정됐다는 증거로 사용하지 않는다. 개인별 경로 소유권은 적용하지 않는다. AI 자체 리뷰 수행 여부는 현재 hook의 검사 대상이 아니다.
