# TS-0014: 병렬 문서 작업의 병합 충돌과 ADR 번호 중복

- **상태:** 완료
- **날짜:** 2026-10-28
- **영역:** repo
- **관련:** S15P31B103-178, [MR !90](https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/90), [ADR-0066](../../adr/0066-self-selected-work.md), [ADR-0058](../../adr/0058-optional-peer-approval.md)

## 증상

자율 업무 선택 문서 MR !90의 GitLab 상태가 `has_conflicts: true`, `detailed_merge_status: conflict`였다. 최신 develop을 작업 브랜치에 병합하자 다음 오류가 재현됐다.

```text
CONFLICT (content): Merge conflict in README.md
CONFLICT (content): Merge conflict in docs/adr/README.md
Automatic merge failed; fix conflicts and then commit the result.
```

## 환경

- Windows PowerShell, `git version 2.55.0.windows.2`.
- 작업 브랜치: `feature/S15P31B103-178-self-selected-work`, 변경 전 `5cd5448a38e675b211824f124b0378e13a83b025`.
- 통합 대상: `origin/develop`의 `12ab7ee95516028fd3a777e69afaca5055c63728`.
- 공통 조상: `1ac117fa54a83f41030a222f3c261feb8180af67`.
- 작업 폴더는 병합 전 깨끗했고 진행 중인 merge/rebase는 없었다. 제품 코드·DB·실행 설정을 바꾸는 작업이 아니다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 로컬에 남은 미완료 병합 때문에 충돌 표시가 발생했다 | `git status`, `MERGE_HEAD`와 rebase 상태 확인 | 틀림. 로컬은 깨끗했고 GitLab의 미병합 MR 자체가 충돌 상태였다 |
| 2 | 양쪽 브랜치가 같은 협업 안내 문단을 바꿨다 | 공통 조상 이후 README 변경과 MR !93의 `ac7f3bf` 비교 | 맞음. 자율 업무 선택 안내와 팀원 승인 의무 폐지 안내가 같은 문단을 수정했다 |
| 3 | ADR 목록의 텍스트 충돌만 해결하면 충분하다 | 양쪽 `docs/adr/0056-*.md`와 목록·참조 검색 | 틀림. 서로 다른 결정이 같은 ADR-0056 번호를 사용해 본문과 링크도 구분해야 했다 |
| 4 | 오래된 작업 브랜치에 최신 develop을 통합하면 충돌을 명시적으로 조정할 수 있다 | `git merge --no-commit --no-ff origin/develop` | 맞음. README와 ADR 목록 두 파일에서 충돌이 재현됐고 나머지 문서는 자동 병합됐다 |

## 근본 원인

MR !90이 병합되기 전에 develop에 다른 문서 변경이 먼저 들어왔다. README의 동일 문단을 서로 다른 목적으로 수정했고, ADR 생성 스크립트는 각 브랜치의 로컬 최대 번호만 읽어 다음 번호를 만들기 때문에 병렬 작업에서 0056이 중복됐다. develop의 0056은 공개 지원 양식 수집 결정이며 MR !90의 0056은 자율 업무 선택 결정이었다. 한쪽 문단이나 ADR 목록을 통째로 선택하면 다른 작업의 규칙 또는 결정 기록을 잃는다.

## 해결

- 해결 커밋: `1b6bf5063139f4d29f9c22a3342eaf63c3f0cd06` (`docs(repo): 최신 develop 통합과 문서 충돌 해소`). 이미 공유한 6개 커밋은 이력 재작성 없이 merge commit으로 보존했다.
- README에는 자율 업무 선택과 선택적 팀원 승인 규칙을 함께 반영했다. ADR-0058 및 최신 PC 앱 구현 안내 등 develop의 후속 변경도 유지했다.
- 먼저 병합된 `0056-public-form-providers.md`는 그대로 보존하고, 미병합 자율 업무 선택 결정만 `0066-self-selected-work.md`로 이동했다. 번호·목록·상태·본문 참조·링크를 함께 수정했다.
- 해결 커밋 기준 문서 34개, 상대 링크 418개를 검사해 누락 대상 0개를 확인했다. 기존 예시 코드 블록 48개(16개 파일)는 보존됐다. 업무 프롬프트 예시는 의도한 규칙 변경이므로 코드 블록 동일성 비교에서 제외했다.
- ADR 66개의 번호가 유일하고 모두 목록에 연결됨을 확인했다. 공개 양식 ADR-0056 전체와 ADR-0037의 상태 외 본문은 develop과 동일했다.
- `git diff --check`, 미해결 index·충돌 표시 검사와 `git merge-tree --write-tree --name-only --messages origin/develop HEAD`가 통과했다. 병합 시뮬레이션은 충돌 없이 tree `752ebc3809280fe1431f89c53a040feb48334b00`을 반환했다.
- 이 기록의 수치는 위 해결 커밋의 로컬 문서 검증 결과다. 기록 추가 후 최종 MR 검증·CI·개발 배포 결과는 MR과 Jira에 따로 남긴다. 문서만 변경해 로컬 앱 빌드·런타임 시험은 실행하지 않았다.

## 재발 방지

[ADR 작성 기준](../../adr/README.md)에 병합 전 최신 develop 반영·번호 중복 확인과 미병합 ADR 재번호 절차를 추가했다. 이미 병합된 번호는 바꾸지 않는다. 자동 병합된 지침도 대상 브랜치와 비교해 최근 승인·기술 경계 규칙이 사라지지 않았는지 확인한다.

재검사 명령(작업 브랜치에서 실행):

```powershell
git fetch origin
git diff --check origin/develop
git diff --name-only --diff-filter=U
git ls-files -u
git merge-tree --write-tree --name-only --messages origin/develop HEAD
Get-ChildItem docs/adr -Filter '*.md' |
  Where-Object { $_.Name -match '^\d{4}-' } |
  Group-Object { $_.Name.Substring(0, 4) } |
  Where-Object Count -gt 1
```

번호 변경 시 해당 결정 제목·파일명과 `ADR-NNNN`을 Markdown 파일에서 함께 검색한다. 다른 결정의 동일한 과거 번호까지 일괄 치환하지 않는다. 상대 링크는 괄호가 포함된 경로도 끝까지 해석해 존재 여부를 검사한다.

## 배운 점

Git의 충돌 해소와 문서의 의미 보존은 별도 검증이다. 다른 파일명으로 추가된 ADR 번호 중복은 Git이 자동으로 검출하지 못한다. 문서만 변경해도 식별자·참조·후속 결정의 일관성을 함께 확인해야 한다.
