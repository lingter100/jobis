---
name: mr
description: 현재 브랜치의 GitLab Merge Request 제목과 본문을 저장소 템플릿에 맞춰 작성한다. 사용자가 MR/PR 작성을 요청하거나 /mr을 입력하면 사용.
---

# Merge Request 작성

규칙 원문: `docs/conventions/git-workflow.md`의 "Merge Request 규칙".

## 절차

1. `docs/conventions/git-workflow.md`의 현재 적용 기준을 확인한다. 최초 CI/CD 전환을 포함한 일반 작업은 `develop`, 검증한 개발 버전의 운영 반영은 `master`를 대상으로 한다. 핫픽스 예외는 워크플로를 따른다.
2. `git log --oneline <대상>..HEAD`와 `git diff <대상>...HEAD --stat`, 필요한 부분은 전체 diff를 읽는다.
3. **제목**: 커밋 컨벤션 형식 `<type>(<scope>): <명사형 제목>` — squash merge 시 이 제목이 최종 커밋 메시지가 되므로 MR 전체를 대표하게 쓴다.
4. **본문**: `.gitlab/merge_request_templates/Default.md` 섹션 구조를 그대로 채운다. Jira 키는 브랜치 이름에서 추출한다. 실제로 확인하지 않은 체크리스트 항목은 체크하지 않는다.
5. AI 자체 리뷰·수정·검증 결과와 Jira 작업 범위·진행 중인 작업과의 충돌 확인 결과를 본문에 기록한다. 자체 리뷰를 독립 리뷰나 팀원 승인으로 표시하지 않는다.
6. 사용자가 push·MR 생성을 요청했다면 해당 권한으로 작업 브랜치를 push하고 MR을 생성한다. 권한이 없는 경우 제목·본문과 생성 링크를 제공한다. MR 생성 요청만으로 병합하지 않는다:
   `https://lab.ssafy.com/s15-final/S15P31B103/-/merge_requests/new?merge_request[source_branch]=<브랜치>&merge_request[target_branch]=<대상>`
