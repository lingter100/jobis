#!/bin/sh
# 값은 출력하지 않고 Git 인덱스에 운영자 자격 증명 파일이 있는지만 검사한다.
set -eu

files=$(git ls-files --cached)
blocked=$(printf '%s\n' "$files" | grep -Ei '(^|/)(jenkins-admin([^/]*\.clixml|\.json)|gitlab-(ci|status)-token\.json)$' || true)
if [ -n "$blocked" ]; then
  printf '%s\n' '[secret-files] 운영자 자격 증명 파일은 Git에 저장할 수 없습니다.' >&2
  printf '%s\n' "$blocked" >&2
  exit 1
fi
