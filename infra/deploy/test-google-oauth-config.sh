#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
env_file="$fixture/app.env"
client_id='1234567890-test.apps.googleusercontent.com'

printf 'GOOGLE_OAUTH_CLIENT_ID=%s\n' "$client_id" > "$env_file"
[[ $(google_oauth_client_id "$env_file") == "$client_id" ]]

printf 'GOOGLE_OAUTH_CLIENT_ID=\n' > "$env_file"
if google_oauth_client_id "$env_file" >/dev/null 2>&1; then
  printf '빈 Google OAuth client ID를 허용했습니다.\n' >&2
  exit 1
fi

printf 'GOOGLE_OAUTH_CLIENT_ID=invalid client id\n' > "$env_file"
if google_oauth_client_id "$env_file" >/dev/null 2>&1; then
  printf '잘못된 Google OAuth client ID를 허용했습니다.\n' >&2
  exit 1
fi

rm "$env_file"
if google_oauth_client_id "$env_file" >/dev/null 2>&1; then
  printf '존재하지 않는 Google OAuth 환경 파일을 허용했습니다.\n' >&2
  exit 1
fi

printf 'Google OAuth 배포 설정 검증 통과\n'
