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
export DOCKER_BUILDKIT=1

# 검사 단계가 실패하면 런타임 이미지 생성과 배포를 진행하지 않는다.
bash infra/deploy/test-google-oauth-config.sh
bash infra/deploy/test-deploy.sh
python3 -m unittest discover -s infra/deploy -p 'test_database_*.py'
python3 -m unittest discover -s infra/jenkins -p 'test_notification_*.py'
python3 -m unittest discover -s infra/scheduler -p 'test_*.py'
docker build --target test --tag "jobis/web-test:$revision" --file apps/web/Dockerfile .
docker build --target test --tag "jobis/api-test:$revision" services/api
docker build --target test --tag "jobis/ai-test:$revision" services/ai
if [[ "$target" == dev ]]; then
  docker build --target runtime --label "org.opencontainers.image.revision=$revision" \
    --tag "jobis/runner:$revision" --file services/runner/Dockerfile .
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
