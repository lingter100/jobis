#!/usr/bin/env bash
# 검증한 시험 앱만 게시한다. 웹/API/DB 배포는 실행하지 않는다.
set -euo pipefail
artifact=${1:?사용법: publish-web-preview.sh 실행파일 SHA256 latest.json}
expected=${2:?SHA256이 필요합니다}
manifest=${3:?latest.json이 필요합니다}
[[ "$expected" =~ ^[0-9a-f]{64}$ ]] || { printf '잘못된 SHA256\n' >&2; exit 2; }
name=$(basename "$artifact")
[[ "$name" =~ ^Jobis-Web-Preview-[0-9A-Za-z.+-]+-[0-9a-f]{8}-x64\.exe$ ]] \
  || { printf '허용하지 않은 파일명\n' >&2; exit 2; }
[[ -f "$artifact" && ! -L "$artifact" && -f "$manifest" && ! -L "$manifest" ]] || exit 2
actual=$(sha256sum "$artifact" | cut -d ' ' -f 1)
[[ "$actual" == "$expected" ]] || { printf '파일 해시 불일치\n' >&2; exit 1; }
[[ "$(head -c 2 "$artifact")" == MZ ]] || { printf 'Windows 실행 파일이 아닙니다.\n' >&2; exit 1; }

root=/var/www/jobis-downloads/web-preview
install -d -m 0755 "$root/releases"
exec 9>"$root/.publish.lock"
flock -x 9
# 공개 metadata의 내용과 실제 파일을 연결하고 같은 버전의 다른 파일 게시를 막는다.
python3 - "$artifact" "$manifest" "$expected" "$root/releases" <<'PY'
import json, pathlib, re, sys
artifact, manifest, expected, releases = sys.argv[1:]
data = json.loads(pathlib.Path(manifest).read_text(encoding="utf-8"))
version = data.get("version", "")
assert re.fullmatch(r"(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?", version), "INVALID_VERSION"
pre = version.split("+", 1)[0].partition("-")[2]
assert not any(re.fullmatch(r"0[0-9]+", part) for part in pre.split(".")), "INVALID_VERSION"
name = pathlib.Path(artifact).name
assert re.fullmatch(r"Jobis-Web-Preview-" + re.escape(version) + r"-[0-9a-f]{8}-x64\.exe", name), "VERSION_FILE_MISMATCH"
assert data.get("schemaVersion") == 1 and data.get("channel") == "preview" and data.get("platform") == "win32" and data.get("arch") == "x64", "INVALID_RELEASE"
assert data.get("sha256") == expected and data.get("bytes") == pathlib.Path(artifact).stat().st_size, "FILE_METADATA_MISMATCH"
assert data.get("downloadUrl") == "https://k15b103.p.ssafy.io:28443/downloads/web-preview/" + name, "INVALID_DOWNLOAD_URL"
for previous in pathlib.Path(releases).glob("*/latest.json"):
    old = json.loads(previous.read_text(encoding="utf-8"))
    assert old["version"] != version or old == data, "VERSION_ALREADY_PUBLISHED"
PY
release="$root/releases/$name"
if [[ -d "$release" ]]; then
  [[ "$(sha256sum "$release/app.exe" | cut -d ' ' -f 1)" == "$expected" ]] \
    || { printf '기존 버전과 내용이 다릅니다.\n' >&2; exit 1; }
  cmp -s "$manifest" "$release/latest.json" || exit 1
else
  stage=$(mktemp -d "$root/releases/.upload-XXXXXXXX")
  install -m 0644 "$artifact" "$stage/app.exe"
  install -m 0644 "$manifest" "$stage/latest.json"
  [[ "$(sha256sum "$stage/app.exe" | cut -d ' ' -f 1)" == "$expected" ]] \
    || { printf '복사 후 파일 해시 불일치\n' >&2; exit 1; }
  chmod 0755 "$stage"
  mv -T "$stage" "$release"
fi
# JSON과 실행 파일을 한 디렉터리 링크로 전환하고 이전 버전은 보존한다.
previous=$(readlink "$root/current" || true)
if [[ -n "$previous" && "$previous" != "releases/$name" ]]; then
  [[ "$previous" =~ ^releases/Jobis-Web-Preview-[0-9A-Za-z.+-]+-[0-9a-f]{8}-x64\.exe$ && -d "$root/$previous" ]] || exit 1
  ln -s "$previous" "$root/.previous-$$"
  mv -Tf "$root/.previous-$$" "$root/previous"
fi
ln -s "releases/$name" "$root/.current-$$"
mv -Tf "$root/.current-$$" "$root/current"
sha256sum "$root/current/app.exe"
