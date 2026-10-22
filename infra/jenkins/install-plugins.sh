#!/usr/bin/env bash
# root로 최초 설치 시 실행. 인증 값은 파일로 전달한다.
set -Eeuo pipefail
[[ $(id -u) == 0 ]] || exit 1
umask 077
auth=/root/jobis-bootstrap/jenkins-cli-auth
printf 'jobis-admin:%s' "$(cat /var/lib/jenkins/secrets/jobis-bootstrap-password)" >"$auth"
curl --fail --silent http://127.0.0.1:18880/jnlpJars/jenkins-cli.jar -o /root/jobis-bootstrap/jenkins-cli.jar
java -jar /root/jobis-bootstrap/jenkins-cli.jar -s http://127.0.0.1:18880/ -http -auth @"$auth" install-plugin \
  gitlab-branch-source workflow-aggregator credentials-binding timestamper junit matrix-auth mattermost
systemctl restart jenkins
# 의존 플러그인 다운로드 실패에도 install-plugin이 0으로 끝날 수 있어 실제 로드를 확인한다.
ready=false
for attempt in {1..60}; do
  if curl --fail --silent http://127.0.0.1:18880/login >/dev/null; then ready=true; break; fi
  sleep 2
done
[[ "$ready" == true ]] || { printf 'Jenkins 재시작 준비 시간 초과\n' >&2; exit 1; }
java -jar /root/jobis-bootstrap/jenkins-cli.jar -s http://127.0.0.1:18880/ -http -auth @"$auth" groovy = <<'GROOVY'
def manager = jenkins.model.Jenkins.get().pluginManager
def required = ['gitlab-branch-source', 'workflow-aggregator', 'credentials-binding', 'timestamper', 'junit', 'matrix-auth', 'mattermost']
def inactive = required.findAll { !manager.getPlugin(it)?.isActive() }
if (inactive || manager.failedPlugins) {
    throw new IllegalStateException('플러그인 로드 실패: ' + inactive + ', dependencies: ' + manager.failedPlugins*.name)
}
println('Required Jenkins plugins are active.')
GROOVY
