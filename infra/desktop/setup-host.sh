#!/usr/bin/env bash
# 관리자가 최초 1회 실행한다. 기존 버전 내용과 서비스 설정은 바꾸지 않는다.
set -euo pipefail
[[ $EUID == 0 ]] || exit 2
id jobis-builder >/dev/null
install -d -o jobis-builder -g jobis-builder -m 0700 /var/lib/jobis-desktop-preview
install -d -o jobis-builder -g jobis-builder -m 0755 \
  /var/www/jobis-downloads/web-preview /var/www/jobis-downloads/web-preview/releases
touch /var/www/jobis-downloads/web-preview/.publish.lock
chown jobis-builder:jobis-builder /var/www/jobis-downloads/web-preview/.publish.lock
chmod 0600 /var/www/jobis-downloads/web-preview/.publish.lock
