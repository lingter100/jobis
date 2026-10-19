#!/bin/sh
# 다음 번호의 ADR 파일을 템플릿으로 생성하고 목록(docs/adr/README.md)에 추가
# 사용: sh scripts/new-adr.sh "제목" kebab-case-slug
#  예) sh scripts/new-adr.sh "데스크톱 프레임워크로 Tauri 선택" desktop-framework
set -e

title="$1"
slug="$2"
if [ -z "$title" ] || [ -z "$slug" ]; then
  echo "사용: sh scripts/new-adr.sh \"제목\" kebab-case-slug" >&2
  exit 1
fi
if ! printf '%s\n' "$slug" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$'; then
  echo "slug는 영어 소문자 kebab-case여야 합니다: $slug" >&2
  exit 1
fi

root=$(git rev-parse --show-toplevel)
dir="$root/docs/adr"

# 가장 큰 번호 + 1 (앞자리 0 제거 후 계산)
last=$(ls "$dir" | grep -E '^[0-9]{4}-' | sed 's/-.*//' | sort -n | tail -n 1 | sed 's/^0*//')
next=$(printf '%04d' $(( ${last:-0} + 1 )))
file="$dir/$next-$slug.md"

sed -e "s/^# ADR-NNNN: 제목/# ADR-$next: $title/" \
    -e "s/^- \*\*상태:\*\* .*/- **상태:** 제안/" \
    -e "s/^- \*\*날짜:\*\* .*/- **날짜:** $(date +%Y-%m-%d)/" \
    "$dir/0000-template.md" > "$file"

printf '| [%s](%s) | %s | 제안 |\n' "$next" "$next-$slug.md" "$title" >> "$dir/README.md"

echo "생성: docs/adr/$next-$slug.md"
