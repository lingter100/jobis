#!/usr/bin/env bash
# root로 최초 설치 시 실행. 인증 값은 파일로 전달한다.
set -Eeuo pipefail
[[ $(id -u) == 0 ]] || exit 1
umask 077
auth=/root/jobis-bootstrap/jenkins-cli-auth
printf 'jobis-admin:%s' "$(cat /var/lib/jenkins/secrets/jobis-bootstrap-password)" >"$auth"
curl --fail --silent http://127.0.0.1:18880/jnlpJars/jenkins-cli.jar -o /root/jobis-bootstrap/jenkins-cli.jar
java -jar /root/jobis-bootstrap/jenkins-cli.jar -s http://127.0.0.1:18880/ -http -auth @"$auth" install-plugin \
  gitlab-branch-source workflow-aggregator credentials-binding timestamper junit matrix-auth
systemctl restart jenkins
