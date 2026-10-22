#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"
init_environment "${1:?사용법: rollback.sh dev 또는 prod}"
[[ -r "$env_file" && -r "$ai_env_file" ]] || { printf '환경 파일을 확인하세요.\n' >&2; exit 1; }
check_database_separation
previous=$(readlink -f "$environment_dir/previous" || true)
current=$(readlink -f "$environment_dir/current" || true)
[[ -f "$previous/release.env" ]] || { printf '이전 배포 기록이 없습니다.\n' >&2; exit 1; }
revision=$(basename "$previous")
verify_release_images "$previous"
printf '이미지만 복원합니다. 현재 DB와 이전 코드의 호환성을 먼저 확인해야 합니다.\n'
if compose_release "$previous" up --detach --wait --wait-timeout 180 && check_release "$revision"; then
  activate_release "$previous" "$current"
  printf '이전 이미지 복원 성공: %s %s\n' "$target" "$revision"
else
  printf '이전 이미지 검증 실패. 직전 상태 복원을 시도합니다.\n' >&2
  if [[ -f "$current/release.env" ]]; then
    if verify_release_images "$current"; then
      compose_release "$current" up --detach --wait --wait-timeout 180 || true
    fi
  fi
  exit 1
fi
