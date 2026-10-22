#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

env_file=${1:?환경 파일 경로가 필요합니다}
output=${2:?백업 출력 파일 경로가 필요합니다}
[[ -r "$env_file" ]] || { printf '환경 파일을 읽을 수 없습니다.\n' >&2; exit 1; }
[[ ! -e "$output" ]] || { printf '기존 백업 파일은 덮어쓰지 않습니다.\n' >&2; exit 1; }

# 값은 데이터로 읽는다. 비밀 파일을 source하거나 평가하지 않는다.
network=$(env_value MYSQL_DOCKER_NETWORK "$env_file")
network_args=()
if [[ -n "$network" ]]; then
  if [[ ! "$network" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$ \
    || "$network" == host || "$network" == bridge || "$network" == none ]]; then
    printf '백업용 Docker 네트워크 이름이 올바르지 않습니다.\n' >&2
    exit 1
  fi
  driver=$(docker network inspect --format '{{.Driver}}' "$network")
  [[ "$driver" == bridge ]] || { printf '백업에는 별도 bridge 네트워크만 사용할 수 있습니다.\n' >&2; exit 1; }
  network_args=(--network "$network")
fi
ca_file=$(env_value MYSQL_SSL_CA_FILE "$env_file")
ca_file=${ca_file:-/etc/ssl/certs/ca-certificates.crt}
if [[ "$ca_file" != /* || "$ca_file" == *,* || "$ca_file" == *$'\n'* || "$ca_file" == *$'\r'* ]]; then
  printf 'CA 파일은 쉼표와 줄바꿈이 없는 절대경로여야 합니다.\n' >&2
  exit 1
fi
ca_file=$(realpath -e -- "$ca_file")
if [[ "$ca_file" != /etc/ssl/certs/ca-certificates.crt ]]; then
  allowed_ca_root=$(realpath -e -- "${JOBIS_ENV_ROOT:-/etc/jobis}")
  [[ "$ca_file" == "$allowed_ca_root/"* ]] || { printf 'CA 파일은 /etc/jobis 아래에 보관하세요.\n' >&2; exit 1; }
fi
[[ -f "$ca_file" && -r "$ca_file" ]] || { printf 'CA 파일을 읽을 수 없습니다.\n' >&2; exit 1; }
grep -q -- '-----BEGIN CERTIFICATE-----' "$ca_file" \
  || { printf 'CA 파일에서 PEM 인증서를 찾을 수 없습니다.\n' >&2; exit 1; }
umask 077
mkdir -p "$(dirname "$output")"
temporary="$output.incomplete"
trap 'rm -f -- "$temporary"' EXIT

# 비밀번호는 환경으로만 전달한다. stdout에는 해당 DB의 SQL 백업만 나온다.
docker run --rm --env-file "$env_file" "${network_args[@]}" \
  --mount "type=bind,src=$ca_file,dst=/tmp/jobis-ca.crt,readonly" \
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
