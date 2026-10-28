#!/usr/bin/env bash
# Windows에서 검증한 시험 앱만 게시한다. 웹/API/DB 배포는 실행하지 않는다.
set -euo pipefail
artifact=${1:?사용법: publish-web-preview.sh 실행파일 SHA256}
expected=${2:?SHA256이 필요합니다}
[[ $EUID == 0 ]] || { printf 'root 권한이 필요합니다.\n' >&2; exit 2; }
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { printf '잘못된 SHA256\n' >&2; exit 2; }
name=$(basename "$artifact")
[[ "$name" =~ ^Jobis-Web-Preview-[0-9A-Za-z.-]+-[0-9a-f]{8}-x64\.exe$ ]] \
  || { printf '허용하지 않은 파일명\n' >&2; exit 2; }
[[ -f "$artifact" && ! -L "$artifact" ]] || exit 2
actual=$(sha256sum "$artifact" | cut -d ' ' -f 1)
[[ "$actual" == "$expected" ]] || { printf '파일 해시 불일치\n' >&2; exit 1; }
[[ "$(head -c 2 "$artifact")" == MZ ]] || { printf 'Windows 실행 파일이 아닙니다.\n' >&2; exit 1; }

root=/var/www/jobis-downloads/web-preview
install -d -m 0755 "$root"
if [[ -e "$root/$name" ]]; then
  [[ "$(sha256sum "$root/$name" | cut -d ' ' -f 1)" == "$expected" ]] \
    || { printf '기존 버전과 내용이 다릅니다.\n' >&2; exit 1; }
else
  install -m 0644 "$artifact" "$root/.upload-$$"
  [[ "$(sha256sum "$root/.upload-$$" | cut -d ' ' -f 1)" == "$expected" ]] \
    || { printf '복사 후 파일 해시 불일치\n' >&2; exit 1; }
  mv -T "$root/.upload-$$" "$root/$name"
fi
# 전송이 끝난 버전만 원자적으로 공개하고, 이전 버전은 복구용으로 보존한다.
ln -s "$name" "$root/.current-$$"
mv -Tf "$root/.current-$$" "$root/current.exe"
sha256sum "$root/current.exe"
