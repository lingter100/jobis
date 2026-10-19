---
name: mr
description: 현재 브랜치의 GitLab Merge Request 제목과 본문을 저장소 템플릿에 맞춰 작성한다. 사용자가 MR/PR 작성을 요청하거나 /mr을 입력하면 사용.
---

# Merge Request 작성

규칙 원문: `docs/conventions/git-workflow.md`의 "Merge Request 규칙".

## 절차

1. 현재 브랜치로 대상 브랜치를 정한다: `feature/*`·`bugfix/*` → `develop`, `release/*`·`hotfix/*` → `master`.
2. `git log --oneline <대상>..HEAD`와 `git diff <대상>...HEAD --stat`, 필요한 부분은 전체 diff를 읽는다.
3. **제목**: 커밋 컨벤션 형식 `<type>(<scope>): <명사형 제목>` — squash merge 시 이 제목이 최종 커밋 메시지가 되므로 MR 전체를 대표하게 쓴다.
4. **본문**: `.gitlab/merge_request_templates/Default.md` 섹션 구조를 그대로 채운다. Jira 키는 브랜치 이름에서 추출한다. 실제로 확인하지 않은 체크리스트 항목은 체크하지 않는다.
5. 원격에 브랜치가 없으면 push가 필요하다고 알리고, 사용자가 허락하면 `git push -u origin <브랜치>`.
6. 결과로 제목·본문을 복사하기 쉽게 출력하고, GitLab MR 생성 링크를 안내한다:
   `https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/new?merge_request[source_branch]=<브랜치>&merge_request[target_branch]=<대상>`
