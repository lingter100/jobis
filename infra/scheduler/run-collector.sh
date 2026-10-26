#!/usr/bin/env bash
# 현재 개발 배포 이미지의 기존 수집기를 별도 컨테이너에서 실행한다.
set -euo pipefail
action=${1:-run}
if (($#)); then shift; fi
case "$action" in enable|run|status|inspect|retry-details) ;; *) exit 2 ;; esac
state_root=${JOBIS_STATE_ROOT:-/var/lib/jobis}
env_root=${JOBIS_ENV_ROOT:-/etc/jobis}
release=$(readlink -f "$state_root/dev/current")
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)
[[ -f "$release/release.env" && -f "$env_root/dev-collector.env" ]] || exit 1
image=$(awk -F= '$1=="AI_IMAGE" {sub(/^[^=]*=/, ""); print}' "$release/release.env")
revision=$(basename "$release")
[[ "$image" =~ ^sha256:[0-9a-f]{64}$ && "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 1
[[ $(awk -F= '$1=="APP_ENV" {print $2}' "$release/release.env") == dev ]] || exit 1
volume=jobis-dev_ai-data
docker volume inspect "$volume" >/dev/null
args=(--rm --init --no-healthcheck --memory 2g --cpus 1 --pids-limit 256 --shm-size 256m
  --security-opt no-new-privileges:true --cap-drop ALL
  --env-file "$env_root/dev-collector.env" --env TZ=Asia/Seoul --env JOBIS_COLLECTOR_ENV=dev
  --env JOBIS_COLLECTOR_REVISION="$revision" --env COLLECTOR_DB_PATH=/app/data/jobs.db
  --env COLLECTOR_PUBLISH=0 --env COLLECTOR_ALERT_WEBHOOK= --env COLLECTOR_DAILY_SUMMARY=0
  --env CUDA_VISIBLE_DEVICES= --env PYTHONPATH=/app
  --mount "type=bind,src=$script_dir/collector_runtime.py,dst=/opt/collector_runtime.py,readonly")
if [[ "$action" == status || "$action" == inspect ]]; then
  args+=(--mount "type=volume,src=$volume,dst=/app/data,readonly")
else
  args+=(--name jobis-dev-collector --mount "type=volume,src=$volume,dst=/app/data")
fi
cidfile="$state_root/dev/collector-$(cat /proc/sys/kernel/random/uuid).cid"
cleanup() {
  if [[ -s "$cidfile" ]]; then
    cid=$(cat "$cidfile")
    if [[ "$cid" =~ ^[0-9a-f]{64}$ ]]; then docker stop --time 20 "$cid" >/dev/null 2>&1 || true; fi
  fi
  rm -f -- "$cidfile"
}
trap cleanup EXIT
trap 'exit 143' TERM INT
# 이번 호출이 만든 컨테이너만 종료한다. 이름 충돌 시 앞 실행을 종료하지 않는다.
docker run --cidfile "$cidfile" "${args[@]}" "$image" python /opt/collector_runtime.py "$action" "$@" &
wait $!
