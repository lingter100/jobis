#!/usr/bin/env bash
# 성공한 개발 웹과 같은 SHA의 검증된 파일만 공개한다.
set -euo pipefail
revision=${1:?소스 SHA가 필요합니다}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || exit 2
state=${JOBIS_DESKTOP_STATE_DIR:-/var/lib/jobis-desktop-preview}
release_root=/var/www/jobis-downloads/web-preview
exec 8>"$state/.build.lock"
flock -x 8
version=$(python3 infra/desktop/release_state.py reserve "$state" "$release_root" "$revision")
result="$state/builds/$revision/result"
hash=$(python3 infra/desktop/release_state.py publish-check "$result" "$release_root" "$revision" "$version")
previous=$(readlink "$release_root/current" || true)
previous_rollback=$(readlink "$release_root/previous" || true)
verify_http() {
  curl --fail --silent --show-error --max-time 30 --resolve k15b103.p.ssafy.io:28443:127.0.0.1 \
    "https://k15b103.p.ssafy.io:28443/downloads/web-preview/latest.json" | cmp - "$result/latest.json" || return 1
  downloaded=$(curl --fail --silent --show-error --max-time 120 --resolve k15b103.p.ssafy.io:28443:127.0.0.1 \
    "https://k15b103.p.ssafy.io:28443/downloads/web-preview/Jobis-Web-Preview-$version-${revision:0:8}-x64.exe" | sha256sum) || return 1
  [[ "${downloaded%% *}" == "$hash" ]]
}
if bash infra/deploy/publish-web-preview.sh "$result/Jobis-Web-Preview-$version-${revision:0:8}-x64.exe" "$hash" "$result/latest.json" \
  && verify_http; then
  python3 infra/desktop/inputs.py published "$revision" "$result" "$state" "${JOBIS_ENV_ROOT:-/etc/jobis}/dev.env"
  printf '데스크톱 최신 버전 게시 완료: %s %s\n' "$version" "$revision"
  exit 0
fi
# HTTP 확인 실패 시에도 기존 공개 버전을 유지한다. 다른 게시가 끝났으면 덮어쓰지 않는다.
exec 9>"$release_root/.publish.lock"
flock -x 9
if [[ "$(readlink "$release_root/current")" == "releases/Jobis-Web-Preview-$version-${revision:0:8}-x64.exe" ]]; then
  if [[ "$previous" =~ ^releases/Jobis-Web-Preview-[0-9A-Za-z.+-]+-[0-9a-f]{8}-x64\.exe$ && -d "$release_root/$previous" ]]; then
    ln -s "$previous" "$release_root/.rollback-$$"
    mv -Tf "$release_root/.rollback-$$" "$release_root/current"
  elif [[ -z "$previous" ]]; then
    rm -- "$release_root/current"
  else
    printf '이전 공개 링크 확인 실패: 수동 점검이 필요합니다.\n' >&2
  fi
  if [[ "$previous_rollback" =~ ^releases/Jobis-Web-Preview-[0-9A-Za-z.+-]+-[0-9a-f]{8}-x64\.exe$ && -d "$release_root/$previous_rollback" ]]; then
    ln -s "$previous_rollback" "$release_root/.previous-rollback-$$"
    mv -Tf "$release_root/.previous-rollback-$$" "$release_root/previous"
  elif [[ -z "$previous_rollback" ]]; then
    rm -f -- "$release_root/previous"
  else
    printf '이전 롤백 링크 확인 실패: 수동 점검이 필요합니다.\n' >&2
  fi
fi
printf '데스크톱 게시 검증 실패: 이전 공개 버전 복구 결과를 확인하세요.\n' >&2
exit 1
