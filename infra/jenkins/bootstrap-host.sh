#!/usr/bin/env bash
# Ubuntu 24.04 전용: SSH/UFW를 유지하면서 CI/CD 호스트 필수 도구를 설치한다.
set -Eeuo pipefail
[[ $(id -u) == 0 ]] || { echo 'sudo로 실행하세요.' >&2; exit 1; }
source /etc/os-release
[[ "$ID" == ubuntu && "$VERSION_ID" == 24.04 ]] || exit 1
export DEBIAN_FRONTEND=noninteractive
export NEEDRESTART_MODE=a
ufw status | grep -q 'Status: active'
ufw status | grep -Eq '^22(/tcp)?[[:space:]]+ALLOW'
apt-get update
apt-get -y -o Dpkg::Options::=--force-confold upgrade
apt-get install -y ca-certificates curl gnupg git unzip fontconfig openjdk-21-jre-headless nginx certbot python3 python3-pymysql
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
curl -fsSL https://pkg.jenkins.io/debian-stable/jenkins.io-2026.key -o /etc/apt/keyrings/jenkins.asc
chmod 0644 /etc/apt/keyrings/docker.asc /etc/apt/keyrings/jenkins.asc
cat >/etc/apt/sources.list.d/docker.sources <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: ${VERSION_CODENAME}
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
printf '%s\n' 'deb [signed-by=/etc/apt/keyrings/jenkins.asc] https://pkg.jenkins.io/debian-stable binary/' >/etc/apt/sources.list.d/jenkins.list
# 패키지 첫 실행부터 Jenkins는 루프백의 비기본 포트에서만 수신한다.
install -d -m 0755 /etc/systemd/system/jenkins.service.d
cat >/etc/systemd/system/jenkins.service.d/override.conf <<'EOF'
[Service]
Environment="JENKINS_PORT=18880"
Environment="JENKINS_LISTEN_ADDRESS=127.0.0.1"
Environment="JAVA_OPTS=-Djava.awt.headless=true -Xms256m -Xmx1024m"
EOF
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin jenkins
systemctl daemon-reload
systemctl enable --now docker jenkins nginx certbot.timer
id jobis-builder >/dev/null 2>&1 || useradd --system --create-home --home-dir /var/lib/jobis-builder --shell /bin/bash jobis-builder
usermod -aG docker jobis-builder
install -d -o jobis-builder -g jobis-builder -m 0750 /var/lib/jobis /var/lib/jobis/dev /var/lib/jobis/prod
install -d -o root -g jobis-builder -m 0750 /etc/jobis
install -d -o root -g root -m 0700 /root/jobis-bootstrap
install -d -o jenkins -g jenkins -m 0700 /var/lib/jenkins/init.groovy.d
docker version --format '{{.Server.Version}}'
docker compose version
java -version
systemctl is-active jenkins docker nginx
ufw status
