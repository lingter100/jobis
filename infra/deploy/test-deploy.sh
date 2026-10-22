#!/usr/bin/env bash
# 실제 Docker·DB·서비스를 변경하지 않고 배포 실패와 복구 분기를 검증한다.
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/bin" "$fixture/env"
mkdir -p "$fixture/scripts"
cp "$script_dir/"{lib.sh,backup.sh,deploy.sh,rollback.sh,compose.yml,compose.dev.yml} "$fixture/scripts/"
script_dir="$fixture/scripts"
export JOBIS_STATE_ROOT="$fixture/state" JOBIS_ENV_ROOT="$fixture/env"
export MOCK_STATE="$fixture/mock"
export PATH="$fixture/bin:$PATH"
printf '%s\n' '-----BEGIN CERTIFICATE-----' '시험용 공개 CA 자리 표시자' '-----END CERTIFICATE-----' > "$fixture/env/dev-ca.crt"
cat > "$fixture/env/dev.env" <<EOF
MYSQL_HOST=jobis-dev-mysql
MYSQL_PORT=24483
MYSQL_DATABASE=jobis_dev
MYSQL_DOCKER_NETWORK=jobis-dev-database
MYSQL_SSL_CA_FILE=$fixture/env/dev-ca.crt
EOF
printf 'MYSQL_HOST=unused\nMYSQL_DATABASE=jobis_prod\n' > "$fixture/env/prod.env"
touch "$fixture/env/dev-ai.env" "$fixture/env/prod-ai.env"
first=1111111111111111111111111111111111111111
second=2222222222222222222222222222222222222222
third=3333333333333333333333333333333333333333

cat > "$fixture/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  network)
    [[ "$2" == inspect ]] || exit 2
    if [[ -f "$MOCK_STATE.network-driver" ]]; then
      cat "$MOCK_STATE.network-driver"
    else
      printf 'bridge\n'
    fi
    exit 0 ;;
  image)
    image=${!#}
    revision=${image##*:}
    revision=${revision#dev-}
    revision=${revision#prod-}
    if [[ -e "$MOCK_STATE.retag-$revision" ]]; then
      revision=9999999999999999999999999999999999999999
    fi
    printf 'sha256:%s%s\n' "$revision" "${revision:0:24}"
    exit 0 ;;
  run)
    printf 'run\n' >> "$MOCK_STATE.run-calls"
    printf '%s\n' "$@" > "$MOCK_STATE.run-args"
    [[ ! -e "$MOCK_STATE.fail-backup" ]] || exit 1
    printf '%s\n' '-- test SQL backup'
    exit 0 ;;
  compose)
    shift
    overlay=0
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --project-name) project=$2; shift 2 ;;
        --project-directory) release=$2; shift 2 ;;
        --env-file) shift 2 ;;
        --file)
          if [[ "$2" == */compose.dev.yml ]]; then overlay=1; fi
          shift 2 ;;
        up|stop|ps) operation=$1; break ;;
        *) exit 2 ;;
      esac
    done
    revision=$(basename "$release")
    printf '%s %s %s overlay=%s\n' "$project" "$operation" "$revision" "$overlay" >> "$MOCK_STATE.calls"
    if [[ "$operation" == up ]]; then
      if [[ -e "$MOCK_STATE.fail-$revision" ]]; then exit 1; fi
      printf '%s' "$revision" > "$MOCK_STATE.$project"
    fi
    ;;
  *) exit 2 ;;
esac
MOCK
cat > "$fixture/bin/curl" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
url=${!#}
case "$url" in
  *:28080/*) project=jobis-dev ;;
  *:18080/*) project=jobis-prod ;;
  *) exit 2 ;;
esac
revision=$(cat "$MOCK_STATE.$project")
if [[ -e "$MOCK_STATE.unhealthy-$revision" ]]; then exit 1; fi
case "$url" in
  */jobis-release.json) printf '{"revision":"%s"}\n' "$revision" ;;
  *) printf '{"status":"ok"}\n' ;;
esac
MOCK
# 재시도 대기만 제거하며 실제 flock은 유지한다.
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/bin/sleep"
chmod +x "$fixture/bin/"*

printf '모의 배포 시험 시작: 실제 Docker·DB·서비스는 변경하지 않습니다.\n'
bash "$script_dir/deploy.sh" dev "$first"
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/current")") == "$first" ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/current" ]]
grep -Fq "jobis-dev up $first overlay=1" "$MOCK_STATE.calls"
grep -Fxq -- '--network' "$MOCK_STATE.run-args"
grep -Fxq 'jobis-dev-database' "$MOCK_STATE.run-args"
grep -Fxq "type=bind,src=$fixture/env/dev-ca.crt,dst=/tmp/jobis-ca.crt,readonly" "$MOCK_STATE.run-args"
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
touch "$MOCK_STATE.retag-$first"
bash "$script_dir/deploy.sh" dev "$first"
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
rm "$MOCK_STATE.retag-$first"

# 같은 커밋의 overlay 내용 변경이나 삭제는 배포 기록을 수정하지 못한다.
cp "$script_dir/compose.dev.yml" "$fixture/original-overlay.yml"
printf '\n# 변경된 overlay\n' >> "$script_dir/compose.dev.yml"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" dev "$first"; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
cp "$fixture/original-overlay.yml" "$script_dir/compose.dev.yml"
mv "$JOBIS_STATE_ROOT/dev/releases/$first/compose.dev.yml" "$fixture/saved-overlay.yml"
if bash "$script_dir/deploy.sh" dev "$first"; then exit 1; fi
mv "$fixture/saved-overlay.yml" "$JOBIS_STATE_ROOT/dev/releases/$first/compose.dev.yml"

cp "$fixture/env/dev.env" "$fixture/env/prod.env"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" prod "$second"; then
  printf '개발·운영 DB가 같은 설정을 허용했습니다.\n' >&2; exit 1
fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
printf 'MYSQL_HOST=unused\nMYSQL_DATABASE=jobis_prod\n' > "$fixture/env/prod.env"

bash "$script_dir/deploy.sh" dev "$second"
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/current")") == "$second" ]]
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/previous")") == "$first" ]]

touch "$MOCK_STATE.fail-$third"
if bash "$script_dir/deploy.sh" dev "$third"; then
  printf '실패한 Compose 배포를 성공으로 처리했습니다.\n' >&2; exit 1
fi
[[ $(cat "$MOCK_STATE.jobis-dev") == "$second" ]]
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/current")") == "$second" ]]
rm "$MOCK_STATE.fail-$third"

touch "$MOCK_STATE.unhealthy-$third"
if bash "$script_dir/deploy.sh" dev "$third"; then
  printf '상태 확인 실패를 성공으로 처리했습니다.\n' >&2; exit 1
fi
[[ $(cat "$MOCK_STATE.jobis-dev") == "$second" ]]
rm "$MOCK_STATE.unhealthy-$third"

touch "$MOCK_STATE.fail-backup"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" dev "$third"; then
  printf 'DB 백업 실패를 성공으로 처리했습니다.\n' >&2; exit 1
fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
rm "$MOCK_STATE.fail-backup"

bash "$script_dir/rollback.sh" dev
[[ $(cat "$MOCK_STATE.jobis-dev") == "$first" ]]
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/previous")") == "$second" ]]

touch "$MOCK_STATE.fail-$third"
if bash "$script_dir/deploy.sh" prod "$third"; then exit 1; fi
grep -Fq "jobis-prod stop $third" "$MOCK_STATE.calls"
[[ ! -e "$JOBIS_STATE_ROOT/prod/current" ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/releases/$third/compose.dev.yml" ]]
if grep -Eq 'jobis-prod .*overlay=1' "$MOCK_STATE.calls"; then exit 1; fi
if grep -Fxq -- '--network' "$MOCK_STATE.run-args"; then exit 1; fi
grep -Fxq 'type=bind,src=/etc/ssl/certs/ca-certificates.crt,dst=/tmp/jobis-ca.crt,readonly' "$MOCK_STATE.run-args"

expect_backup_rejection() {
  local before
  before=$(wc -l < "$MOCK_STATE.run-calls")
  if bash "$script_dir/backup.sh" "$fixture/env/invalid.env" "$fixture/rejected.sql.gz"; then
    printf '잘못된 백업 연결 설정을 허용했습니다.\n' >&2; exit 1
  fi
  [[ $(wc -l < "$MOCK_STATE.run-calls") == "$before" ]]
  [[ ! -e "$fixture/rejected.sql.gz" && ! -e "$fixture/rejected.sql.gz.incomplete" ]]
}

for invalid_network in host bridge none 'jobis db' 'container:other'; do
  cp "$fixture/env/dev.env" "$fixture/env/invalid.env"
  printf 'MYSQL_DOCKER_NETWORK=%s\n' "$invalid_network" >> "$fixture/env/invalid.env"
  expect_backup_rejection
done
cp "$fixture/env/dev.env" "$fixture/env/invalid.env"
printf 'MYSQL_DOCKER_NETWORK=$(touch %s)\n' "$fixture/should-not-exist" >> "$fixture/env/invalid.env"
expect_backup_rejection
[[ ! -e "$fixture/should-not-exist" ]]

cp "$fixture/env/dev-ca.crt" "$fixture/outside-ca.crt"
ln -s "$fixture/outside-ca.crt" "$fixture/env/linked-ca.crt"
printf '인증서 아님\n' > "$fixture/env/not-a-cert.crt"
for invalid_ca in relative.crt "$fixture/outside-ca.crt" "$fixture/env/linked-ca.crt" \
  "$fixture/env/missing.crt" "$fixture/env/not-a-cert.crt" "$fixture/env/comma,ca.crt"; do
  cp "$fixture/env/dev.env" "$fixture/env/invalid.env"
  printf 'MYSQL_SSL_CA_FILE=%s\n' "$invalid_ca" >> "$fixture/env/invalid.env"
  expect_backup_rejection
done
cp "$fixture/env/dev.env" "$fixture/env/invalid.env"
printf 'host\n' > "$MOCK_STATE.network-driver"
expect_backup_rejection

printf '모의 배포·DB/overlay 격리·고정 이미지·실패 복구·백업 네트워크/CA 검증 통과\n'
