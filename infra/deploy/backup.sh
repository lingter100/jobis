#!/usr/bin/env bash
set -euo pipefail

env_file=${1:?환경 파일 경로가 필요합니다}
output=${2:?백업 출력 파일 경로가 필요합니다}
[[ -r "$env_file" ]] || { printf '환경 파일을 읽을 수 없습니다.\n' >&2; exit 1; }
[[ ! -e "$output" ]] || { printf '기존 백업 파일은 덮어쓰지 않습니다.\n' >&2; exit 1; }
umask 077
mkdir -p "$(dirname "$output")"
temporary="$output.incomplete"
trap 'rm -f -- "$temporary"' EXIT

# 비밀번호는 환경으로만 전달한다. stdout에는 해당 DB의 SQL 백업만 나온다.
docker run --rm --env-file "$env_file" \
  --mount type=bind,src=/etc/ssl/certs/ca-certificates.crt,dst=/tmp/jobis-ca.crt,readonly \
  mysql:8.4@sha256:76f0358884cb92d9a086d24e5671c38048d3fef40f2588703d73eb55392d6b69 sh -eu -c '
    : "${MYSQL_HOST:?}" "${MYSQL_DATABASE:?}" "${MYSQL_USER:?}" "${MYSQL_PASSWORD:?}"
    export MYSQL_PWD="$MYSQL_PASSWORD"
    exec mysqldump --host="$MYSQL_HOST" --port="${MYSQL_PORT:-3306}" \
      --user="$MYSQL_USER" --ssl-mode=VERIFY_IDENTITY --ssl-ca=/tmp/jobis-ca.crt \
      --single-transaction --quick --no-tablespaces --set-gtid-purged=OFF \
      --column-statistics=0 --skip-lock-tables "$MYSQL_DATABASE"
  ' | gzip > "$temporary"
gzip --test "$temporary"
mv -- "$temporary" "$output"
printf 'DB 백업 완료: %s\n' "$output"
