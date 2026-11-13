#!/usr/bin/env bash
# deploy.sh와 rollback.sh가 공유하는 환경 검증·상태 전환 함수.
set -euo pipefail

init_environment() {
  target=${1:?환경을 지정하세요}
  case "$target" in
    dev) web_port=28080; public_port=28443 ;;
    prod) web_port=18080; public_port=18443 ;;
    *) printf '허용하지 않은 환경: %s\n' "$target" >&2; exit 2 ;;
  esac
  state_root=${JOBIS_STATE_ROOT:-/var/lib/jobis}
  env_root=${JOBIS_ENV_ROOT:-/etc/jobis}
  environment_dir="$state_root/$target"
  env_file="$env_root/$target.env"
  ai_env_file="$env_root/$target-ai.env"
  umask 027
  mkdir -p "$environment_dir/releases" "$environment_dir/backups"
  # 수동 실행과 Jenkins 실행도 동일한 서버 잠금을 사용한다.
  exec 9>"$state_root/deploy.lock"
  flock -w 1800 9
}

compose_release() {
  local release=$1
  shift
  local compose_args=(--project-name "jobis-$target" --project-directory "$release"
    --env-file "$release/release.env" --file "$release/compose.yml")
  if [[ -f "$release/compose.dev.yml" ]]; then
    [[ "$target" == dev ]] || { printf '운영 배포에 개발 DB overlay를 적용할 수 없습니다.\n' >&2; return 1; }
    compose_args+=(--file "$release/compose.dev.yml")
  fi
  if [[ -f "$release/compose.runner.yml" ]]; then
    [[ "$target" == dev ]] || return 1
    compose_args+=(--file "$release/compose.runner.yml")
  fi
  docker compose "${compose_args[@]}" "$@"
}

env_value() {
  awk -F= -v key="$1" '$1 == key {sub(/^[^=]*=/, ""); sub(/\r$/, ""); value=$0} END {print value}' "$2"
}

google_oauth_client_id_for_key() {
  local key=$1 source_file=$2 client_id
  [[ -r "$source_file" ]] || {
    printf 'Google OAuth 환경 파일을 읽을 수 없습니다: %s\n' "$source_file" >&2
    return 1
  }
  client_id=$(env_value "$key" "$source_file")
  [[ -n "$client_id" ]] || {
    printf '%s가 설정되지 않았습니다: %s\n' "$key" "$source_file" >&2
    return 1
  }
  [[ "$client_id" =~ ^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$ ]] || {
    printf '%s 형식이 올바르지 않습니다: %s\n' "$key" "$source_file" >&2
    return 1
  }
  printf '%s\n' "$client_id"
}

google_oauth_client_id() {
  google_oauth_client_id_for_key GOOGLE_OAUTH_CLIENT_ID "$1"
}

google_oauth_desktop_client_id() {
  google_oauth_client_id_for_key GOOGLE_OAUTH_DESKTOP_CLIENT_ID "$1"
}

google_oauth_desktop_client_secret() {
  local source_file=$1 client_secret
  [[ -r "$source_file" ]] || {
    printf 'Google OAuth 환경 파일을 읽을 수 없습니다: %s\n' "$source_file" >&2
    return 1
  }
  client_secret=$(env_value GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET "$source_file")
  [[ "$client_secret" =~ ^[A-Za-z0-9_-]+$ && ${#client_secret} -ge 10 && ${#client_secret} -le 256 ]] || {
    printf 'GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET가 없거나 형식이 올바르지 않습니다: %s\n' "$source_file" >&2
    return 1
  }
  printf '%s\n' "$client_secret"
}

verify_image_reference() {
  local image_id=$1 anchor=$2 actual_id
  [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || {
    printf '보존 이미지 ID 형식이 올바르지 않습니다: %s\n' "$anchor" >&2; return 1;
  }
  actual_id=$(docker image inspect --format '{{.Id}}' "$anchor") || {
    printf '보존 이미지 태그가 없습니다: %s\n' "$anchor" >&2; return 1;
  }
  [[ "$actual_id" == "$image_id" ]] || {
    printf '보존 이미지 태그가 최초 기록과 다릅니다: %s\n' "$anchor" >&2; return 1;
  }
  actual_id=$(docker image inspect --format '{{.Id}}' "$image_id") || {
    printf '보존 이미지 ID를 조회할 수 없습니다: %s\n' "$anchor" >&2; return 1;
  }
  [[ "$actual_id" == "$image_id" ]] || return 1
}

retain_image() {
  local service=$1 tag=$2 candidate=$3
  local anchor="jobis/$service-retained:$tag"
  local record_dir="$state_root/images/$service"
  local record="$record_dir/$tag.env" image_id
  if [[ -f "$record" ]]; then
    [[ $(env_value IMAGE_ANCHOR "$record") == "$anchor" ]] || {
      printf '보존 이미지 기록의 태그가 다릅니다: %s\n' "$record" >&2; return 1;
    }
    image_id=$(env_value IMAGE_ID "$record")
    verify_image_reference "$image_id" "$anchor" || return 1
  else
    # 기록 없는 기존 태그를 임의로 채택하거나 덮어쓰지 않는다.
    if docker image inspect "$anchor" >/dev/null 2>&1; then
      printf '보존 태그에 대응하는 최초 기록이 없습니다: %s\n' "$anchor" >&2; return 1
    fi
    image_id=$(docker image inspect --format '{{.Id}}' "$candidate") || return 1
    [[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
    docker image tag "$image_id" "$anchor" || return 1
    verify_image_reference "$image_id" "$anchor" || return 1
    mkdir -p "$record_dir" || return 1
    printf 'IMAGE_ID=%s\nIMAGE_ANCHOR=%s\n' "$image_id" "$anchor" > "$record.next" || return 1
    mv -Tf "$record.next" "$record" || return 1
  fi
  printf '%s\n' "$image_id"
}

verify_release_images() {
  local release=$1 revision service key tag image_id anchor
  revision=$(env_value IMAGE_TAG "$release/release.env")
  [[ "$revision" =~ ^[0-9a-f]{40}$ && $(env_value APP_ENV "$release/release.env") == "$target" ]] || {
    printf '배포 기록의 커밋 또는 환경이 올바르지 않습니다.\n' >&2; return 1;
  }
  local services=(api ai web)
  if [[ -f "$release/compose.runner.yml" ]]; then services+=(runner); fi
  for service in "${services[@]}"; do
    key=${service^^}
    tag=$revision
    [[ "$service" != web ]] || tag="$target-$revision"
    image_id=$(env_value "${key}_IMAGE" "$release/release.env")
    anchor=$(env_value "${key}_IMAGE_ANCHOR" "$release/release.env")
    [[ "$anchor" == "jobis/$service-retained:$tag" ]] || {
      printf '배포 기록에 일치하는 보존 태그가 없습니다: %s %s\n' "$revision" "$service" >&2; return 1;
    }
    verify_image_reference "$image_id" "$anchor" || return 1
  done
}

check_database_separation() {
  local other=prod
  [[ "$target" != prod ]] || other=dev
  local other_file="$env_root/$other.env"
  [[ -r "$other_file" ]] || return 0
  local this_host other_host this_database other_database this_port other_port
  # 파일을 shell로 실행하지 않으며 비밀번호를 읽거나 출력하지 않는다.
  this_host=$(env_value MYSQL_HOST "$env_file")
  other_host=$(env_value MYSQL_HOST "$other_file")
  this_database=$(env_value MYSQL_DATABASE "$env_file")
  other_database=$(env_value MYSQL_DATABASE "$other_file")
  this_port=$(env_value MYSQL_PORT "$env_file")
  other_port=$(env_value MYSQL_PORT "$other_file")
  if [[ "${this_host,,}" == "${other_host,,}" \
    && "${this_port:-3306}" == "${other_port:-3306}" \
    && "$this_database" == "$other_database" ]]; then
    printf '개발·운영 환경이 같은 MySQL 스키마를 사용하여 배포를 중단합니다.\n' >&2
    return 1
  fi
}

check_release() {
  local revision=$1
  local base="http://127.0.0.1:$web_port"
  local attempt
  for attempt in {1..20}; do
    if curl --fail --silent --show-error --max-time 10 "$base/health/web" >/dev/null \
      && curl --fail --silent --show-error --max-time 10 "$base/health/api" >/dev/null \
      && curl --fail --silent --show-error --max-time 10 "$base/health/ai" >/dev/null \
      && curl --fail --silent --show-error --max-time 10 "$base/api/v1/auth/csrf" >/dev/null \
      && curl --fail --silent --show-error --max-time 10 "$base/.well-known/jobis-release.json" \
        | grep -Fq "\"revision\":\"$revision\""; then
      return 0
    fi
    sleep 3
  done
  return 1
}

activate_release() {
  local release=$1
  local old=${2:-}
  if [[ -n "$old" && "$old" != "$release" ]]; then
    ln -sfn "$old" "$environment_dir/previous.next"
    mv -Tf "$environment_dir/previous.next" "$environment_dir/previous"
  fi
  ln -sfn "$release" "$environment_dir/current.next"
  mv -Tf "$environment_dir/current.next" "$environment_dir/current"
}
