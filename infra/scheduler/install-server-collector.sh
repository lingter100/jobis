#!/usr/bin/env bash
# 명시적으로 실행할 때만 개발 수집 운영을 활성화한다. 일반 배포는 예약을 켜지 않는다.
set -euo pipefail
[[ $(id -u) == 0 ]] || { printf '서버 관리자 실행이 필요합니다.\n' >&2; exit 1; }
release=$(readlink -f /var/lib/jobis/dev/current)
[[ -f "$release/collector/run-collector.sh" ]] || exit 1
if [[ ! -f /etc/jobis/dev-collector.env ]]; then
  install -o root -g jobis-builder -m 0640 /dev/null /etc/jobis/dev-collector.env
  printf '%s\n' 'JOBIS_COLLECTOR_SOURCES=rallit,alio,groups,work24,demoday,ats,careerlink,applyin' > /etc/jobis/dev-collector.env
fi
sudo -u jobis-builder bash "$release/collector/run-collector.sh" enable
for unit in jobis-dev-collector.service jobis-dev-collector.timer jobis-dev-collector-health.service jobis-dev-collector-health.timer; do
  install -o root -g root -m 0644 "$release/collector/$unit" "/etc/systemd/system/$unit"
done
systemctl daemon-reload
systemctl enable --now jobis-dev-collector.timer jobis-dev-collector-health.timer
systemctl list-timers --all 'jobis-dev-collector*' --no-pager
