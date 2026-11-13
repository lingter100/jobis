#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

target=${1:?사용법: ci.sh dev 또는 prod}
case "$target" in
  dev) public_port=28443 ;;
  prod) public_port=18443 ;;
  *) printf '허용하지 않은 환경: %s\n' "$target" >&2; exit 2 ;;
esac
repo=$(git rev-parse --show-toplevel)
cd "$repo"
revision=$(git rev-parse HEAD)
origin="https://${DEPLOY_HOST:-k15b103.p.ssafy.io}:$public_port"
oauth_env_file="${JOBIS_ENV_ROOT:-/etc/jobis}/$target.env"
google_client_id=$(google_oauth_client_id "$oauth_env_file")
google_oauth_desktop_client_id "$oauth_env_file" >/dev/null
export DOCKER_BUILDKIT=1

# 빌드마다 이미지·캐시가 쌓여 2026-11-13 빌드 서버 디스크가 가득 찼다(ENOSPC, TS-0102).
# 시험용 이미지는 배포·되돌리기에 쓰지 않으므로 이번 빌드 것을 포함해 끝날 때 지운다.
# 빌드 캐시는 시작 전에 20GB만 남기고 오래된 것부터 지운다. 정리 실패로 빌드를 멈추지 않는다.
remove_test_images() {
  docker images --format '{{.Repository}}:{{.Tag}}' |
    grep -E '^jobis/(web|api|ai)-test:' |
    xargs -r docker rmi >/dev/null 2>&1 || true
}
trap remove_test_images EXIT
docker builder prune -f --max-used-space 20gb >/dev/null 2>&1 || true

# 검사 단계가 실패하면 런타임 이미지 생성과 배포를 진행하지 않는다.
bash infra/deploy/test-google-oauth-config.sh
bash infra/deploy/test-deploy.sh
python3 -m unittest discover -s infra/deploy -p 'test_database_*.py'
python3 -m unittest discover -s infra/deploy -p 'test_career_*.py'
python3 -m unittest discover -s infra/jenkins -p 'test_notification_*.py'
python3 -m unittest discover -s infra/scheduler -p 'test_*.py'
python3 -m unittest discover -s infra/desktop -p 'test_*.py'
docker build --target test --tag "jobis/web-test:$revision" --file apps/web/Dockerfile .
docker build --target test --tag "jobis/api-test:$revision" services/api
docker build --target test --build-context pc_observation=apps/desktop/src \
  --tag "jobis/ai-test:$revision" services/ai
if [[ "$target" == dev ]]; then
  docker build --target runtime --label "org.opencontainers.image.revision=$revision" \
    --tag "jobis/runner:$revision" --file services/runner/Dockerfile .
  # 이미지 빌드의 root 시험과 별개로 배포 UID/파일시스템/Chromium sandbox에서 시작한다.
  docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev,size=536870912 \
    --shm-size 512m --security-opt no-new-privileges:true \
    --security-opt "seccomp=$repo/infra/deploy/runner-seccomp.json" \
    --env RUNNER_STATE_DIR=/tmp/runner-state --env RUNNER_VAULT_KEY=0000000000000000000000000000000000000000000000000000000000000000 \
    "jobis/runner:$revision" node --input-type=module -e \
    'import { configuredRunner } from "./src/browser.ts"; const r = await configuredRunner(); await r.shutdown(); console.log("runner runtime startup passed");'
fi

docker build --target runtime --label "org.opencontainers.image.revision=$revision" \
  --tag "jobis/api:$revision" services/api
docker build --target runtime --label "org.opencontainers.image.revision=$revision" \
  --tag "jobis/ai:$revision" services/ai
docker build --target runtime --tag "jobis/web:$target-$revision" \
  --label "org.opencontainers.image.revision=$revision" \
  --build-arg "NEXT_PUBLIC_API_BASE_URL=$origin" \
  --build-arg "NEXT_PUBLIC_AI_API_URL=$origin" \
  --build-arg "NEXT_PUBLIC_GOOGLE_CLIENT_ID=$google_client_id" \
  --build-arg "BUILD_SHA=$revision" --build-arg "APP_ENV=$target" \
  --file apps/web/Dockerfile .
printf '검사와 이미지 빌드 완료: %s %s\n' "$target" "$revision"
