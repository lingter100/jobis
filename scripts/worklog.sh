#!/bin/sh
# 작업 일지(docs/records/worklog/<작성자>/YYYY-MM-DD.md)에 현재 시각과 한 줄 기록을 붙인다. 파일이 없으면 만든다.
# 사용: sh scripts/worklog.sh <작성자-영문-kebab> "<한 일·결과·판단>"
#  예) sh scripts/worklog.sh hong-gildong "EXP-0047 8B G1-200 채점: 엄격 87.73% (기준 87.88), 차이 없음"
# 비밀번호·토큰·접속 주소·개인정보·공고 원문·모델 출력 원문은 적지 않는다.
set -e

author="$1"; text="$2"
if [ -z "$author" ] || [ -z "$text" ]; then
  echo "사용: sh scripts/worklog.sh <작성자-영문-kebab> \"<내용>\"" >&2
  exit 1
fi
if ! printf '%s\n' "$author" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$'; then
  echo "작성자는 영어 소문자 kebab-case여야 합니다: $author" >&2
  exit 1
fi

root=$(git rev-parse --show-toplevel)
dir="$root/docs/records/worklog/$author"
file="$dir/$(date +%Y-%m-%d).md"
mkdir -p "$dir"
if [ ! -f "$file" ]; then
  printf '# %s 작업 일지 (%s)\n\n' "$(date +%Y-%m-%d)" "$author" > "$file"
fi
printf -- '- %s %s\n' "$(date +%H:%M)" "$text" >> "$file"
echo "기록: docs/records/worklog/$author/$(date +%Y-%m-%d).md"
