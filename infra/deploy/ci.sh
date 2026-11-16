#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"

# 사용법: ci.sh <dev|prod> [all|build|verify]
#   all    검사 뒤 런타임 이미지를 만든다(기본값, 운영 배포 전 순서).
#   build  배포 스크립트 검사와 런타임 이미지 생성만 한다(개발 선배포).
#   verify 서비스 시험만 한다(개발 배포 뒤 검사). 순서와 이유는 ADR-0166.
target=${1:?사용법: ci.sh dev 또는 prod [all|build|verify]}
mode=${2:-all}
case "$target" in
  dev) public_port=28443 ;;
  prod) public_port=18443 ;;
  *) printf '허용하지 않은 환경: %s\n' "$target" >&2; exit 2 ;;
esac
case "$mode" in
  all|build|verify) ;;
  *) printf '허용하지 않은 실행 방식: %s\n' "$mode" >&2; exit 2 ;;
esac
repo=$(git rev-parse --show-toplevel)
cd "$repo"
revision=$(git rev-parse HEAD)
origin="https://${DEPLOY_HOST:-k15b103.p.ssafy.io}:$public_port"
oauth_env_file="${JOBIS_ENV_ROOT:-/etc/jobis}/$target.env"
google_client_id=$(google_oauth_client_id "$oauth_env_file")
google_oauth_desktop_client_id "$oauth_env_file" >/dev/null
export DOCKER_BUILDKIT=1

# 실행·직전 배포 및 최근 앱을 보존하는 보관 정책은 retention.py가 적용한다(TS-0114).
# 시험용 이미지는 배포·되돌리기에 쓰지 않으므로 이번 빌드 것을 포함해 끝날 때 지운다.
# 정리 실패나 20GiB 미만 여유 공간은 빌드 전에 명시적으로 중단한다.
log_dir=$(mktemp -d)
cleanup() {
  rm -rf -- "$log_dir"
  docker images --format '{{.Repository}}:{{.Tag}}' |
    grep -E '^jobis/(web|api|ai)-test:' |
    xargs -r docker rmi >/dev/null 2>&1 || true
}
trap cleanup EXIT
if [[ "$mode" != verify ]]; then
  python3 "$script_dir/retention.py" --apply --revision "$revision"
fi

# 서로 독립인 이미지 빌드를 동시에 실행한다. 출력은 작업별로 모아 끝난 뒤 순서대로 보여 준다.
job_names=()
job_pids=()
start_job() {
  local name=$1
  shift
  "$@" > "$log_dir/$name.log" 2>&1 &
  job_names+=("$name")
  job_pids+=("$!")
}
finish_jobs() {
  local failed=0 index status
  for index in "${!job_pids[@]}"; do
    if wait "${job_pids[$index]}"; then status=통과; else status=실패; failed=1; fi
    printf '\n===== %s: %s =====\n' "${job_names[$index]}" "$status"
    cat "$log_dir/${job_names[$index]}.log"
  done
  job_names=()
  job_pids=()
  return "$failed"
}

# 배포 스크립트 자체의 검사. 실제 Docker·DB·서비스를 바꾸지 않고 수 초 안에 끝나 배포 전에 항상 실행한다.
verify_deploy_scripts() {
  bash scripts/check-secret-files.sh
  bash infra/deploy/test-google-oauth-config.sh
  bash infra/deploy/test-deploy.sh
  python3 -m unittest discover -s infra/deploy -p 'test_database_*.py'
  python3 -m unittest discover -s infra/deploy -p 'test_career_*.py'
  python3 -m unittest discover -s infra/deploy -p 'test_retention.py'
  python3 -m unittest discover -s infra/jenkins -p 'test_*.py'
  python3 -m unittest discover -s infra/scheduler -p 'test_*.py'
  python3 -m unittest discover -s infra/desktop -p 'test_*.py'
}

# 서비스 시험은 시험 이미지 빌드 안에서 실행한다. 4 vCPU 서버에서 시험끼리 자원을 다투지 않게 차례로 실행한다.
verify_services() {
  docker build --target test --tag "jobis/web-test:$revision" --file apps/web/Dockerfile .
  docker build --target test --tag "jobis/api-test:$revision" services/api
  docker build --target test --build-context pc_observation=apps/desktop/src \
    --tag "jobis/ai-test:$revision" services/ai
}

# API·AI·실행기 이미지는 내용이 같으면 이미지 ID도 같아야 한다. 그래야 배포가 바뀌지 않은 서비스를
# 다시 띄우지 않는다. 커밋마다 달라지는 SHA 라벨과 provenance 기록을 넣지 않는다.
# 커밋 대응은 태그(jobis/<서비스>:<SHA>)와 배포 기록(release.env)으로 확인한다.
build_runner_image() {
  docker build --target runtime --provenance=false \
    --tag "jobis/runner:$revision" --file services/runner/Dockerfile .
  # 이미지 빌드의 root 시험과 별개로 배포 UID/파일시스템/Chromium sandbox에서 시작한다.
  docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev,size=536870912 \
    --shm-size 512m --security-opt no-new-privileges:true \
    --security-opt "seccomp=$repo/infra/deploy/runner-seccomp.json" \
    --env RUNNER_STATE_DIR=/tmp/runner-state --env RUNNER_VAULT_KEY=0000000000000000000000000000000000000000000000000000000000000000 \
    "jobis/runner:$revision" node --input-type=module -e \
    'import { configuredRunner } from "./src/browser.ts"; const r = await configuredRunner(); await r.shutdown(); console.log("runner runtime startup passed");'
}
build_api_image() {
  docker build --target runtime --provenance=false --tag "jobis/api:$revision" services/api
}
build_ai_image() {
  docker build --target runtime --provenance=false --tag "jobis/ai:$revision" services/ai
}
# 웹은 화면에 배포 SHA를 넣으므로 커밋마다 새 이미지다. 데스크톱 준비 단계가 이 라벨로 SHA를 대조한다.
build_web_image() {
  docker build --target runtime --tag "jobis/web:$target-$revision" \
    --label "org.opencontainers.image.revision=$revision" \
    --build-arg "NEXT_PUBLIC_API_BASE_URL=$origin" \
    --build-arg "NEXT_PUBLIC_AI_API_URL=$origin" \
    --build-arg "NEXT_PUBLIC_GOOGLE_CLIENT_ID=$google_client_id" \
    --build-arg "BUILD_SHA=$revision" --build-arg "APP_ENV=$target" \
    --file apps/web/Dockerfile .
}
build_runtime_images() {
  if [[ "$target" == dev ]]; then start_job runner build_runner_image; fi
  start_job api build_api_image
  start_job ai build_ai_image
  start_job web build_web_image
  finish_jobs
}

# 검사 단계가 실패하면 뒤 단계를 진행하지 않는다.
case "$mode" in
  all)
    verify_deploy_scripts
    verify_services
    build_runtime_images
    printf '검사와 이미지 빌드 완료: %s %s\n' "$target" "$revision" ;;
  build)
    verify_deploy_scripts
    build_runtime_images
    printf '이미지 빌드 완료(서비스 시험은 배포 뒤 실행): %s %s\n' "$target" "$revision" ;;
  verify)
    verify_services
    printf '서비스 시험 통과: %s %s\n' "$target" "$revision" ;;
esac
