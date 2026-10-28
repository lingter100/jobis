#!/bin/sh
# 트러블슈팅(TS)·실험(EXP) 기록 파일을 다음 번호로 만들고 docs/records/README.md 목록에 추가
# 사용: sh scripts/new-record.sh troubleshooting|experiment "제목" kebab-case-slug [영역]
#  예) sh scripts/new-record.sh experiment "교사 출력 형식 v2와 v3 비교" teacher-format-v2-v3 ai
set -e

kind="$1"; title="$2"; slug="$3"; area="${4:-}"
case "$kind" in
  troubleshooting) prefix="TS" ;;
  experiment) prefix="EXP" ;;
  *) echo "사용: sh scripts/new-record.sh troubleshooting|experiment \"제목\" kebab-case-slug [영역]" >&2; exit 1 ;;
esac
if [ -z "$title" ] || [ -z "$slug" ]; then
  echo "사용: sh scripts/new-record.sh $kind \"제목\" kebab-case-slug [영역]" >&2
  exit 1
fi
if ! printf '%s\n' "$slug" | grep -Eq '^[a-z0-9]+(-[a-z0-9]+)*$'; then
  echo "slug는 영어 소문자 kebab-case여야 합니다: $slug" >&2
  exit 1
fi

root=$(git rev-parse --show-toplevel)
dir="$root/docs/records/${kind}s"
[ "$kind" = "troubleshooting" ] && dir="$root/docs/records/troubleshooting"
last=$(ls "$dir" | grep -E '^[0-9]{4}-' | sed 's/-.*//' | sort -n | tail -n 1 | sed 's/^0*//')
next=$(printf '%04d' $(( ${last:-0} + 1 )))
file="$dir/$next-$slug.md"
status="진행 중"; [ "$kind" = "experiment" ] && status="계획"

sed -e "s/^# $prefix-NNNN: 제목/# $prefix-$next: $title/" \
    -e "s/^- \*\*날짜:\*\* YYYY-MM-DD/- **날짜:** $(date +%Y-%m-%d)/" \
    ${area:+-e "s/^- \*\*영역:\*\* .*/- **영역:** $area/"} \
    "$dir/0000-template.md" > "$file"

# 종류별 표의 마지막 행 뒤에 추가한다 (트러블슈팅은 '## 실험' 바로 앞 표, 실험은 파일 끝 표)
row=$(printf '| [%s-%s](%s/%s-%s.md) | %s | %s | %s |' "$prefix" "$next" "$(basename "$dir")" "$next" "$slug" "$title" "${area:--}" "$status")
readme="$root/docs/records/README.md"
awk -v row="$row" -v kind="$kind" '
  { line[NR] = $0 }
  END {
    stop = NR + 1
    if (kind == "troubleshooting") for (i = 1; i <= NR; i++) if (line[i] ~ /^## 실험/) { stop = i; break }
    last = stop - 1
    while (last > 0 && line[last] == "") last--
    for (i = 1; i <= NR; i++) { print line[i]; if (i == last) print row }
  }' "$readme" > "$readme.tmp"
mv "$readme.tmp" "$readme"
echo "생성: docs/records/$(basename "$dir")/$next-$slug.md"
