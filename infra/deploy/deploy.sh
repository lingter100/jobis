#!/usr/bin/env bash
set -euo pipefail
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$script_dir/lib.sh"
init_environment "${1:?사용법: deploy.sh dev 또는 prod 커밋SHA}"
revision=${2:?40자리 Git 커밋 SHA가 필요합니다}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { printf '잘못된 커밋 SHA\n' >&2; exit 2; }
[[ -r "$env_file" ]] || { printf '배포 환경 파일 없음: %s\n' "$env_file" >&2; exit 1; }
[[ -r "$ai_env_file" ]] || { printf 'AI 환경 파일 없음: %s\n' "$ai_env_file" >&2; exit 1; }
check_database_separation

release="$environment_dir/releases/$revision"
mkdir -p "$release"
if [[ -f "$release/compose.yml" ]] && ! cmp -s "$script_dir/compose.yml" "$release/compose.yml"; then
  printf '해당 커밋의 기존 배포 설정이 다릅니다. 과거 복원은 rollback.sh를 사용하세요.\n' >&2
  exit 1
fi
if [[ "$target" == dev ]]; then
  [[ -f "$script_dir/compose.dev.yml" ]] || { printf '개발 DB overlay 파일이 없습니다.\n' >&2; exit 1; }
  if [[ -f "$release/release.env" && ! -f "$release/compose.dev.yml" ]] \
    || { [[ -f "$release/compose.dev.yml" ]] && ! cmp -s "$script_dir/compose.dev.yml" "$release/compose.dev.yml"; }; then
    printf '해당 커밋의 기존 개발 DB overlay가 다릅니다. 새 커밋으로 배포하세요.\n' >&2
    exit 1
  fi
elif [[ -e "$release/compose.dev.yml" ]]; then
  printf '운영 배포 기록에 개발 DB overlay가 있어 중단합니다.\n' >&2
  exit 1
fi
cp "$script_dir/compose.yml" "$release/compose.yml"
if [[ "$target" == dev ]]; then
  cp "$script_dir/compose.dev.yml" "$release/compose.dev.yml"
  if [[ -f "$script_dir/compose.runner.yml" ]]; then
    [[ -r "$env_root/dev-runner.env" ]] || { printf '실행기 환경 파일이 없습니다.\n' >&2; exit 1; }
    for file in compose.runner.yml runner-seccomp.json; do
      if [[ -f "$release/$file" ]] && ! cmp -s "$script_dir/$file" "$release/$file"; then
        printf '동일 커밋 실행기 설정 변경을 거부합니다.\n' >&2; exit 1
      fi
      cp "$script_dir/$file" "$release/$file"
    done
  fi
  # 예약 작업은 수동 활성화하며, 실행 코드는 현재 배포와 함께 버전 관리한다.
  mkdir -p "$release/collector"
  cp "$script_dir/../scheduler/"{collector_runtime.py,run-collector.sh,install-server-collector.sh,jobis-dev-collector*} "$release/collector/"
  # 비밀이 없는 진입점은 컨테이너의 별도 UID 10001도 읽을 수 있어야 한다.
  chmod 0644 "$release/collector/collector_runtime.py"
fi
# 재빌드 태그가 이동해도 Docker가 이전 manifest를 지우지 않도록 최초 이미지를 보존한다.
# API/AI의 최초 기록은 dev/prod가 공유하며 같은 커밋의 새 빌드로 덮어쓰지 않는다.
if [[ ! -f "$release/release.env" ]]; then
  api_image=$(retain_image api "$revision" "jobis/api:$revision")
  ai_image=$(retain_image ai "$revision" "jobis/ai:$revision")
  web_image=$(retain_image web "$target-$revision" "jobis/web:$target-$revision")
  cat > "$release/release.env.next" <<EOF
IMAGE_TAG=$revision
API_IMAGE=$api_image
API_IMAGE_ANCHOR=jobis/api-retained:$revision
AI_IMAGE=$ai_image
AI_IMAGE_ANCHOR=jobis/ai-retained:$revision
WEB_IMAGE=$web_image
WEB_IMAGE_ANCHOR=jobis/web-retained:$target-$revision
APP_ENV=$target
APP_ENV_FILE=$env_file
APP_AI_ENV_FILE=$ai_env_file
WEB_HTTP_PORT=$web_port
PUBLIC_ORIGIN=https://${DEPLOY_HOST:-k15b103.p.ssafy.io}:$public_port
EOF
  if [[ "$target" == dev && -f "$release/compose.runner.yml" ]]; then
    runner_image=$(retain_image runner "$revision" "jobis/runner:$revision")
    printf 'RUNNER_IMAGE=%s\nRUNNER_IMAGE_ANCHOR=jobis/runner-retained:%s\nAPP_RUNNER_ENV_FILE=%s/dev-runner.env\n' \
      "$runner_image" "$revision" "$env_root" >> "$release/release.env.next"
  fi
  mv -Tf "$release/release.env.next" "$release/release.env"
fi
verify_release_images "$release"
previous=$(readlink -f "$environment_dir/current" || true)
[[ -f "$previous/release.env" ]] || previous=""
python3 "$script_dir/career_storage.py" prepare "$target" "$(env_value API_IMAGE "$release/release.env")"

if [[ "$target" == prod ]]; then
  # 잠금 FD 9를 보존하고 DB 백업·복원 시험·교체·앱 검증·실패 복구를 한 흐름으로 실행한다.
  python3 "$script_dir/promote-database.py" deploy "$revision" "$release"
  exit
fi

# API 쓰기를 잠시 멈춰 SQL과 첨부 암호문을 같은 시점에 보관한다.
# 백업 실패·중단 시 기존 API를 다시 열며, 불완전한 백업으로 새 배포를 진행하지 않는다.
career_api_paused=false
resume_backup_api() {
  if [[ "$career_api_paused" == true && -n "$previous" ]]; then
    compose_release "$previous" up --detach --wait --wait-timeout 180 api \
      || printf '백업 후 기존 API 재시작 실패. 운영자 확인이 필요합니다.\n' >&2
  fi
}
trap resume_backup_api EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ -n "$previous" ]]; then
  career_api_paused=true
  compose_release "$previous" stop api
fi
database_backup="$environment_dir/backups/$(date -u +%Y%m%dT%H%M%S%NZ)-$revision.sql.gz"
bash "$script_dir/backup.sh" "$env_file" "$database_backup"
python3 "$script_dir/career_storage.py" backup "$target" "$(env_value AI_IMAGE "$release/release.env")" \
  "$env_file" "$database_backup"

if compose_release "$release" up --detach --wait --wait-timeout 180 && check_release "$revision"; then
  career_api_paused=false
  activate_release "$release" "$previous"
  printf '배포 성공: %s %s\n' "$target" "$revision"
else
  printf '배포 검증 실패. 컨테이너 상태:\n' >&2
  compose_release "$release" ps >&2 || true
  if [[ -n "$previous" && "$previous" != "$release" ]]; then
    previous_revision=$(basename "$previous")
    if verify_release_images "$previous" \
      && compose_release "$previous" up --detach --wait --wait-timeout 180 \
      && check_release "$previous_revision"; then
      career_api_paused=false
      printf '이전 이미지 복원 완료: %s. DB는 자동 복원하지 않았습니다.\n' "$previous_revision" >&2
    else
      printf '이전 이미지 복원도 실패했습니다. 운영자 확인이 필요합니다.\n' >&2
    fi
  elif [[ -z "$previous" ]]; then
    # 최초 배포 실패 시 실패한 컨테이너를 계속 공개하지 않는다. 볼륨은 보존한다.
    compose_release "$release" stop || true
  else
    printf '현재 버전 재배포 실패. 기존 컨테이너를 보존했습니다.\n' >&2
  fi
  exit 1
fi
trap - EXIT
trap - INT TERM
