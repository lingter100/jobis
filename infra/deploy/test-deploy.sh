#!/usr/bin/env bash
# 실제 Docker·DB·서비스를 변경하지 않고 배포 실패와 복구 분기를 검증한다.
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/bin" "$fixture/env"
mkdir -p "$fixture/scripts"
mkdir -p "$fixture/scheduler"
cp "$script_dir/../scheduler/"{collector_runtime.py,run-collector.sh,install-server-collector.sh,jobis-dev-collector*} "$fixture/scheduler/"
cp "$script_dir/"{lib.sh,backup.sh,deploy.sh,rollback.sh,compose.yml,compose.dev.yml,compose.runner.yml,runner-seccomp.json,career_storage.py,career_archive.py} "$fixture/scripts/"
script_dir="$fixture/scripts"
export JOBIS_STATE_ROOT="$fixture/state" JOBIS_ENV_ROOT="$fixture/env"
export MOCK_STATE="$fixture/mock"
export PATH="$fixture/bin:$PATH"
mkdir -p "$MOCK_STATE.images/tags" "$MOCK_STATE.images/ids"
printf '%s\n' '-----BEGIN CERTIFICATE-----' '시험용 공개 CA 자리 표시자' '-----END CERTIFICATE-----' > "$fixture/env/dev-ca.crt"
cat > "$fixture/env/dev.env" <<EOF
MYSQL_HOST=jobis-dev-mysql
MYSQL_PORT=24483
MYSQL_DATABASE=jobis_dev
MYSQL_DOCKER_NETWORK=jobis-dev-database
MYSQL_SSL_CA_FILE=$fixture/env/dev-ca.crt
EOF
printf 'MYSQL_HOST=unused\nMYSQL_DATABASE=jobis_prod\n' > "$fixture/env/prod.env"
touch "$fixture/env/dev-ai.env" "$fixture/env/prod-ai.env" "$fixture/env/dev-runner.env"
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
    if [[ "$2" == tag ]]; then
      image_id=$3
      [[ -f "$MOCK_STATE.images/ids/$image_id" ]] || exit 1
      printf '%s\n' "$image_id" > "$MOCK_STATE.images/tags/${4//\//_}"
      printf '%s %s\n' "$image_id" "$4" >> "$MOCK_STATE.tag-calls"
      exit 0
    fi
    [[ "$2" == inspect ]] || exit 2
    image=${!#}
    if [[ "$image" == sha256:* ]]; then
      image_id=$image
    else
      [[ -f "$MOCK_STATE.images/tags/${image//\//_}" ]] || exit 1
      image_id=$(cat "$MOCK_STATE.images/tags/${image//\//_}")
    fi
    [[ -f "$MOCK_STATE.images/ids/$image_id" ]] || exit 1
    printf '%s\n' "$image_id"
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
      for key in API_IMAGE AI_IMAGE WEB_IMAGE; do
        image_id=$(awk -F= -v key="$key" '$1 == key {print $2}' "$release/release.env")
        [[ -f "$MOCK_STATE.images/ids/$image_id" ]] || exit 1
      done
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
# 운영 DB 교체 내부는 별도 Python 실패/복구 시험에서 검증한다. 이 시험은 위임 경계를 검사한다.
cat > "$fixture/bin/python3" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
if [[ "$1" == */career_storage.py ]]; then
  printf '%s %s\n' "$2" "$3" >> "$MOCK_STATE.career-calls"
  if [[ "$2" == backup ]]; then
    [[ -s "$6" && ! -e "$MOCK_STATE.fail-career-backup" ]] || exit 1
  fi
  exit 0
fi
[[ "$1" == */promote-database.py && "$2" == deploy && "$4" == "$JOBIS_STATE_ROOT/prod/releases/$3" ]]
printf '%s %s\n' "$3" "$4" >> "$MOCK_STATE.promotion-calls"
[[ ! -e "$MOCK_STATE.fail-$3" ]]
MOCK
# 재시도 대기만 제거하며 실제 flock은 유지한다.
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/bin/sleep"
chmod +x "$fixture/bin/"*

# containerd처럼 빌드 태그가 이동하면 이름이 없는 이전 manifest ID를 즉시 제거한다.
mock_build() {
  local reference=$1 revision=$2 suffix=$3 old_id=""
  local tag_file="$MOCK_STATE.images/tags/${reference//\//_}"
  local image_id="sha256:$revision$suffix"
  [[ ! -f "$tag_file" ]] || old_id=$(cat "$tag_file")
  touch "$MOCK_STATE.images/ids/$image_id"
  printf '%s\n' "$image_id" > "$tag_file"
  if [[ -n "$old_id" ]] && ! grep -Fxq "$old_id" "$MOCK_STATE.images/tags/"*; then
    rm -f "$MOCK_STATE.images/ids/$old_id"
  fi
}
for revision in "$first" "$second" "$third"; do
  mock_build "jobis/api:$revision" "$revision" aaaaaaaaaaaaaaaaaaaaaaaa
  mock_build "jobis/ai:$revision" "$revision" bbbbbbbbbbbbbbbbbbbbbbbb
  mock_build "jobis/runner:$revision" "$revision" cccccccccccccccccccccccc
  mock_build "jobis/web:dev-$revision" "$revision" dddddddddddddddddddddddd
  mock_build "jobis/web:prod-$revision" "$revision" eeeeeeeeeeeeeeeeeeeeeeee
done
rebuilt=9999999999999999999999999999999999999999
# 대조군: 보존 태그 없이 재빌드하면 이전 ID 조회부터 실패해야 한다.
mock_build jobis/unretained:test "$first" ffffffffffffffffffffffff
unretained_id=$(docker image inspect --format '{{.Id}}' jobis/unretained:test)
mock_build jobis/unretained:test "$rebuilt" ffffffffffffffffffffffff
if docker image inspect "$unretained_id"; then exit 1; fi

printf '모의 배포 시험 시작: 실제 Docker·DB·서비스는 변경하지 않습니다.\n'
bash "$script_dir/deploy.sh" dev "$first"
[[ $(stat -c '%a' "$JOBIS_STATE_ROOT/dev/releases/$first/collector/collector_runtime.py") == 644 ]]
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/current")") == "$first" ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/current" ]]
grep -Fq "jobis-dev up $first overlay=1" "$MOCK_STATE.calls"
grep -Fxq -- '--network' "$MOCK_STATE.run-args"
grep -Fxq 'jobis-dev-database' "$MOCK_STATE.run-args"
grep -Fxq "type=bind,src=$fixture/env/dev-ca.crt,dst=/tmp/jobis-ca.crt,readonly" "$MOCK_STATE.run-args"
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
grep -Fxq "API_IMAGE_ANCHOR=jobis/api-retained:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
grep -Fxq "RUNNER_IMAGE_ANCHOR=jobis/runner-retained:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
[[ -f "$JOBIS_STATE_ROOT/dev/releases/$first/runner-seccomp.json" ]]
cp "$JOBIS_STATE_ROOT/dev/releases/$first/release.env" "$fixture/first-release.env"
tag_calls=$(wc -l < "$MOCK_STATE.tag-calls")
mock_build "jobis/api:$first" "$rebuilt" aaaaaaaaaaaaaaaaaaaaaaaa
mock_build "jobis/ai:$first" "$rebuilt" bbbbbbbbbbbbbbbbbbbbbbbb
mock_build "jobis/web:dev-$first" "$rebuilt" dddddddddddddddddddddddd
bash "$script_dir/deploy.sh" dev "$first"
cmp -s "$fixture/first-release.env" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
[[ $(wc -l < "$MOCK_STATE.tag-calls") == "$tag_calls" ]]
for service in api ai web; do
  tag=$first
  [[ "$service" != web ]] || tag="dev-$first"
  image_id=$(docker image inspect --format '{{.Id}}' "jobis/$service-retained:$tag")
  [[ "$image_id" == "sha256:$first"* ]]
  docker image inspect "$image_id" >/dev/null
done

expect_deploy_rejection() {
  local before backup_before
  before=$(wc -l < "$MOCK_STATE.calls")
  backup_before=$(wc -l < "$MOCK_STATE.run-calls")
  if bash "$script_dir/deploy.sh" dev "$first"; then exit 1; fi
  [[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
  [[ $(wc -l < "$MOCK_STATE.run-calls") == "$backup_before" ]]
  cmp -s "$fixture/first-release.env" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
}
# 태그 변경·삭제·ID 소실은 DB 백업과 Compose보다 먼저 차단한다.
anchor_file="$MOCK_STATE.images/tags/jobis_api-retained:$first"
cp "$anchor_file" "$fixture/original-anchor"
cat "$MOCK_STATE.images/tags/jobis_api:$first" > "$anchor_file"
expect_deploy_rejection
cp "$fixture/original-anchor" "$anchor_file"
mv "$anchor_file" "$fixture/missing-anchor"
expect_deploy_rejection
mv "$fixture/missing-anchor" "$anchor_file"
image_id=$(cat "$anchor_file")
mv "$MOCK_STATE.images/ids/$image_id" "$fixture/missing-image"
expect_deploy_rejection
mv "$fixture/missing-image" "$MOCK_STATE.images/ids/$image_id"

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
[[ $(wc -l < "$MOCK_STATE.calls") == "$((before + 2))" ]]
[[ $(cat "$MOCK_STATE.jobis-dev") == "$second" ]]
rm "$MOCK_STATE.fail-backup"

# SQL은 성공해도 첨부 복원 시험이 실패하면 새 앱을 시작하지 않고 기존 API를 다시 연다.
touch "$MOCK_STATE.fail-career-backup"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" dev "$third"; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$((before + 2))" ]]
[[ $(cat "$MOCK_STATE.jobis-dev") == "$second" ]]
rm "$MOCK_STATE.fail-career-backup"
grep -Fxq 'prepare dev' "$MOCK_STATE.career-calls"
grep -Fxq 'backup dev' "$MOCK_STATE.career-calls"

# 수동 롤백도 변경된 보존 태그가 있으면 기존 서비스를 건드리지 않는다.
cp "$anchor_file" "$fixture/rollback-anchor"
cat "$MOCK_STATE.images/tags/jobis_api:$first" > "$anchor_file"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/rollback.sh" dev; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
cp "$fixture/rollback-anchor" "$anchor_file"
bash "$script_dir/rollback.sh" dev
[[ $(cat "$MOCK_STATE.jobis-dev") == "$first" ]]
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/previous")") == "$second" ]]

touch "$MOCK_STATE.fail-$third"
if bash "$script_dir/deploy.sh" prod "$third"; then exit 1; fi
grep -Fq "$third $JOBIS_STATE_ROOT/prod/releases/$third" "$MOCK_STATE.promotion-calls"
[[ ! -e "$JOBIS_STATE_ROOT/prod/current" ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/releases/$third/compose.dev.yml" ]]
if grep -Eq 'jobis-prod .*overlay=1' "$MOCK_STATE.calls"; then exit 1; fi
# 운영 백업의 네트워크/CA도 별도로 확인한다.
bash "$script_dir/backup.sh" "$fixture/env/prod.env" "$fixture/prod-backup.sql.gz"
if grep -Fxq -- '--network' "$MOCK_STATE.run-args"; then exit 1; fi
grep -Fxq 'type=bind,src=/etc/ssl/certs/ca-certificates.crt,dst=/tmp/jobis-ca.crt,readonly' "$MOCK_STATE.run-args"

# 다른 환경의 최초 배포도 전역 보존 기록과 태그가 다르면 중단한다.
record="$JOBIS_STATE_ROOT/images/api/$first.env"
cp "$record" "$fixture/original-retention.env"
printf 'IMAGE_ID=sha256:%saaaaaaaaaaaaaaaaaaaaaaaa\nIMAGE_ANCHOR=jobis/api-retained:%s\n' \
  "$rebuilt" "$first" > "$record"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" prod "$first"; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
[[ ! -f "$JOBIS_STATE_ROOT/prod/releases/$first/release.env" ]]
cp "$fixture/original-retention.env" "$record"

# 태그만 남고 최초 기록이 없으면 재빌드된 이미지를 임의로 채택하지 않는다.
mv "$record" "$fixture/missing-retention.env"
if bash "$script_dir/deploy.sh" prod "$first"; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
[[ ! -f "$JOBIS_STATE_ROOT/prod/releases/$first/release.env" ]]
mv "$fixture/missing-retention.env" "$record"

# 다른 환경도 재빌드된 API/AI 대신 동일 SHA의 최초 보존 이미지를 사용한다.
bash "$script_dir/deploy.sh" prod "$first"
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/prod/releases/$first/release.env"
grep -Fq "AI_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/prod/releases/$first/release.env"
grep -Fxq "WEB_IMAGE_ANCHOR=jobis/web-retained:prod-$first" "$JOBIS_STATE_ROOT/prod/releases/$first/release.env"
[[ $(wc -l < "$MOCK_STATE.tag-calls") == 14 ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/releases/$first/compose.runner.yml" ]]
if grep -q '^RUNNER_IMAGE=' "$JOBIS_STATE_ROOT/prod/releases/$first/release.env"; then exit 1; fi

# 보존 필드가 없던 과거 릴리스를 자동으로 수정하거나 새 이미지로 바꾸지 않는다.
grep -v '_IMAGE_ANCHOR=' "$fixture/first-release.env" > "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
cp "$JOBIS_STATE_ROOT/dev/releases/$first/release.env" "$fixture/legacy-release.env"
before=$(wc -l < "$MOCK_STATE.calls")
if bash "$script_dir/deploy.sh" dev "$first"; then exit 1; fi
[[ $(wc -l < "$MOCK_STATE.calls") == "$before" ]]
cmp -s "$fixture/legacy-release.env" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
cp "$fixture/first-release.env" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"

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

printf '모의 배포·DB/overlay 격리·보존 태그/재빌드 GC·실패 복구·백업 네트워크/CA 검증 통과\n'
