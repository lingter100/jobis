#!/usr/bin/env bash
# 웹 배포 전에 exe를 준비한다. 이 단계에서는 공개 latest를 바꾸지 않는다.
set -euo pipefail
umask 0027
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../deploy/lib.sh
source "$script_dir/../deploy/lib.sh"
revision=${1:?소스 SHA가 필요합니다}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 2
[[ "$(git rev-parse HEAD)" == "$revision" ]] || exit 2
state=${JOBIS_DESKTOP_STATE_DIR:-/var/lib/jobis-desktop-preview}
oauth_env_file="${JOBIS_ENV_ROOT:-/etc/jobis}/dev.env"
google_desktop_client_id=$(google_oauth_desktop_client_id "$oauth_env_file")
google_desktop_client_secret=$(google_oauth_desktop_client_secret "$oauth_env_file")
release_root=/var/www/jobis-downloads/web-preview
[[ -d "$state" && -w "$state" ]] || { echo '먼저 infra/desktop/setup-host.sh를 실행하세요.' >&2; exit 2; }
exec 8>"$state/.build.lock"
flock -x 8
# 앱 묶음 복사·압축 전에도 여유를 확인한다. 잠금 안에서 정리는 중첩 실행하지 않는다.
python3 infra/deploy/retention.py --check-space-only --min-free-gib 8
version=$(python3 infra/desktop/release_state.py reserve "$state" "$release_root" "$revision")
result="$state/builds/$revision/result"
output=apps/desktop/release/web-preview
mkdir -p "$output"
if [[ ! -d "$result" ]]; then
  image="jobis/web:dev-$revision"
  [[ "$(docker inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" == "$revision" ]] || exit 1
  docker build --file infra/desktop/Dockerfile --tag jobis/desktop-builder:preview .
  stage=$(mktemp -d "$state/work-$revision-XXXXXXXX")
  container=
  builder_container=
  cleanup() {
    if [[ -n "$builder_container" ]] && docker container inspect "$builder_container" >/dev/null 2>&1; then
      docker rm -f "$builder_container" >/dev/null
    fi
    [[ -z "$container" ]] || docker rm "$container" >/dev/null
    # mktemp로 만든 작업 디렉터리만 정리하며 상태·게시 파일은 보존한다.
    [[ "$stage" == "$state/work-$revision-"* && -d "$stage" && ! -L "$stage" ]] && rm -rf -- "$stage"
  }
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  # 웹 셸이 직접 불러오는 PcAgent와 공용 실행기 보안 코드를 같은 소스 SHA로 묶는다.
  git archive "$revision" apps/desktop/package.json apps/desktop/tsconfig.json \
    apps/desktop/web-preview apps/desktop/src services/runner/src \
    apps/web/src/lib/desktop-release.ts | tar -x -C "$stage"
  mkdir -p "$stage/web" "$state/cache" "$stage/apps/desktop"
  container=$(docker create "$image")
  docker cp "$container:/usr/share/nginx/html/." "$stage/web/"
  docker rm "$container" >/dev/null
  container=
  ln -s /opt/jobis-package/node_modules "$stage/apps/desktop/node_modules"
  builder_container="jobis-desktop-${revision:0:12}-$$"
  oauth_build_env="$stage/desktop-oauth.env"
  printf 'GOOGLE_OAUTH_DESKTOP_CLIENT_ID=%s\nGOOGLE_OAUTH_DESKTOP_CLIENT_SECRET=%s\n' \
    "$google_desktop_client_id" "$google_desktop_client_secret" > "$oauth_build_env"
  chmod 600 "$oauth_build_env"
  docker run --rm --name "$builder_container" --cpus=2 --memory=4g --pids-limit=512 \
    --user "$(id -u):$(id -g)" --cap-drop=ALL --security-opt no-new-privileges:true \
    --mount "type=bind,src=$stage,dst=/work" --mount "type=bind,src=$state/cache,dst=/cache" \
    --env XDG_CACHE_HOME=/cache --env ELECTRON_BUILDER_CACHE=/cache/builder \
    --env ELECTRON_BUILDER_COMPRESSION_LEVEL=5 \
    --env WINEPREFIX=/cache/wine --env "JOBIS_DESKTOP_VERSION=$version" \
    --env-file "$oauth_build_env" \
    --env "JOBIS_DESKTOP_SOURCE_REVISION=$revision" --env JOBIS_DESKTOP_STATIC_DIR=/work/web \
    jobis/desktop-builder:preview bash -c \
      'node --test apps/desktop/web-preview/*.test.mjs && node apps/desktop/web-preview/build.mjs'
  builder_container=
  built="$stage/apps/desktop/release/web-preview"
  python3 infra/desktop/release_state.py verify "$built" "$release_root" "$revision" "$version"
  mkdir -p "$(dirname "$result")"
  ready=$(mktemp -d "$(dirname "$result")/.ready-XXXXXXXX")
  cp "$built/Jobis-Web-Preview-$version-${revision:0:8}-x64.exe" "$built/latest.json" "$built/build-info.json" "$ready/"
  python3 infra/desktop/inputs.py stamp "$revision" "$ready" unused "$oauth_env_file"
  mv -T "$ready" "$result"
fi
python3 infra/desktop/inputs.py verify "$revision" "$result" unused "$oauth_env_file"
python3 infra/desktop/release_state.py verify "$result" "$release_root" "$revision" "$version"
cp "$result/Jobis-Web-Preview-$version-${revision:0:8}-x64.exe" "$result/latest.json" "$result/build-info.json" "$output/"
printf '%s\n' "$version" > "$output/version.txt"
printf '데스크톱 빌드 준비 완료: %s %s\n' "$version" "$revision"
