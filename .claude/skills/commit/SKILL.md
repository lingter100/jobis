---
name: commit
description: 저장소 커밋 컨벤션(type(scope): 한국어 명사형 제목)에 맞춰 변경 사항을 영역별로 나눠 커밋한다. 사용자가 커밋을 요청하거나 /commit을 입력하면 사용.
---

# 컨벤션 커밋

규칙 원문: `docs/conventions/commit-convention.md`, `AGENTS.md`의 "브랜치"·"커밋"·"ADR" 절.

## 절차

1. `git branch --show-current` — `master`/`develop`이면 직접 커밋하지 않는다. 기존 변경을 보존하고 일반 작업은 최신 `origin/develop` 기반 작업 브랜치를 사용한다. 최초 CI/CD 전환·핫픽스는 현재 Git 워크플로를 따르며, 기존 작업 브랜치가 있으면 확인 후 이어 간다.
2. `git status`, `git diff`, `git diff --staged`로 실제 변경을 모두 읽고 Jira 작업 범위·진행 중인 작업과의 충돌·AI 자체 리뷰·검증 결과를 확인한다.
3. 변경을 **scope(영역) 단위**로 묶는다. 같은 영역 안에서도 목적이 다르면(기능 vs 리팩터링 vs 포맷) 나눈다.
4. 묶음마다:
   - 파일을 지정해 `git add <파일...>` (`git add -A`/`.` 금지, `.env`·키 파일 제외 확인)
   - 메시지 작성: `<type>(<scope>): <명사형 제목>`, 필요하면 빈 줄 후 본문(무엇을·왜), Jira 키가 있으면 `Refs: S15P31B103-<번호>`
   - Jira 키는 브랜치 이름(`feature/S15P31B103-42-...`)에서 추출할 수 있다.
   - 여러 줄 메시지는 heredoc 또는 `-F <파일>`로 전달한다.
5. hook 실패 시 오류 메시지를 읽고 메시지를 고쳐 다시 커밋한다. `--no-verify` 금지.
6. 이번 변경에 되돌리기 어려운 기술 결정이 포함되었는데 ADR이 없으면 `/adr` 작성을 제안한다.
7. 결과로 `git log --oneline -n <커밋 수>`를 보여준다. push는 사용자가 요청할 때만 한다.
