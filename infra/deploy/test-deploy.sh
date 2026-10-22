#!/usr/bin/env bash
# 실제 Docker·DB·서비스를 변경하지 않고 배포 실패와 복구 분기를 검증한다.
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fixture=$(mktemp -d)
trap 'rm -rf -- "$fixture"' EXIT
mkdir -p "$fixture/bin" "$fixture/env"
export JOBIS_STATE_ROOT="$fixture/state" JOBIS_ENV_ROOT="$fixture/env"
export MOCK_STATE="$fixture/mock"
export PATH="$fixture/bin:$PATH"
printf 'MYSQL_HOST=unused\nMYSQL_DATABASE=jobis_dev\n' > "$fixture/env/dev.env"
printf 'MYSQL_HOST=unused\nMYSQL_DATABASE=jobis_prod\n' > "$fixture/env/prod.env"
touch "$fixture/env/dev-ai.env" "$fixture/env/prod-ai.env"
first=1111111111111111111111111111111111111111
second=2222222222222222222222222222222222222222
third=3333333333333333333333333333333333333333

cat > "$fixture/bin/docker" <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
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
    [[ ! -e "$MOCK_STATE.fail-backup" ]] || exit 1
    printf '%s\n' '-- test SQL backup'
    exit 0 ;;
  compose)
    shift
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --project-name) project=$2; shift 2 ;;
        --project-directory) release=$2; shift 2 ;;
        --env-file|--file) shift 2 ;;
        up|stop|ps) operation=$1; break ;;
        *) exit 2 ;;
      esac
    done
    revision=$(basename "$release")
    printf '%s %s %s\n' "$project" "$operation" "$revision" >> "$MOCK_STATE.calls"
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

bash "$script_dir/deploy.sh" dev "$first"
[[ $(basename "$(readlink -f "$JOBIS_STATE_ROOT/dev/current")") == "$first" ]]
[[ ! -e "$JOBIS_STATE_ROOT/prod/current" ]]
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
touch "$MOCK_STATE.retag-$first"
bash "$script_dir/deploy.sh" dev "$first"
grep -Fq "API_IMAGE=sha256:$first" "$JOBIS_STATE_ROOT/dev/releases/$first/release.env"
rm "$MOCK_STATE.retag-$first"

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

printf '배포 상태·환경 격리·Compose 실패·상태 확인 실패·백업 실패·롤백 검사 통과\n'
