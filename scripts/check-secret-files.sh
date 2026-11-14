#!/usr/bin/env bash
# 값은 출력하지 않고 Git 인덱스에 운영자 자격 증명 파일이 있는지만 검사한다.
set -euo pipefail

# Git의 한글·따옴표 이스케이프와 파일명 개행에 영향을 받지 않도록 NUL로 읽는다.
git ls-files --cached -z | (
  blocked=0
  while IFS= read -r -d '' file; do
    name=${file##*/}
    case "${name,,}" in
      jenkins-admin.json|jenkins-admin*.clixml|gitlab-ci-token.json|gitlab-status-token.json)
        printf '%s\n' '[secret-files] 운영자 자격 증명 파일은 Git에 저장할 수 없습니다.' >&2
        printf '%q\n' "$file" >&2
        blocked=1
        ;;
    esac
  done
  exit "$blocked"
)
