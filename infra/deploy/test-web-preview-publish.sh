#!/usr/bin/env bash
# Linux root 환경에서 임시 공개 경로와 작은 MZ fixture만 사용한다.
set -euo pipefail
[[ $EUID == 0 ]] || exit 2
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
fixture=$(mktemp -d /tmp/jobis-publish-test-XXXXXXXX)
trap 'rm -rf -- "$fixture"' EXIT
sed "s|root=/var/www/jobis-downloads/web-preview|root=$fixture/public|" "$script_dir/publish-web-preview.sh" > "$fixture/publish.sh"
first=Jobis-Web-Preview-9.9.9-preview.1-12345678-x64.exe
second=Jobis-Web-Preview-9.9.9-preview.2-12345678-x64.exe
printf 'MZ-test-one' > "$fixture/$first"
printf 'MZ-test-two' > "$fixture/$second"
python3 - "$fixture" "$first" "$second" <<'PY'
import hashlib, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
for name in sys.argv[2:]:
    blob = (root/name).read_bytes()
    data = dict(schemaVersion=1, channel="preview", platform="win32", arch="x64", version=name.removeprefix("Jobis-Web-Preview-").rsplit("-", 2)[0], downloadUrl="https://k15b103.p.ssafy.io:28443/downloads/web-preview/"+name, bytes=len(blob), sha256=hashlib.sha256(blob).hexdigest())
    (root/(name+".json")).write_text(json.dumps(data))
PY
hash1=$(sha256sum "$fixture/$first" | cut -d ' ' -f 1)
hash2=$(sha256sum "$fixture/$second" | cut -d ' ' -f 1)
bash "$fixture/publish.sh" "$fixture/$first" "$hash1" "$fixture/$first.json"
before=$(readlink "$fixture/public/current")
if bash "$fixture/publish.sh" "$fixture/$second" "$hash1" "$fixture/$second.json"; then exit 1; fi
[[ "$(readlink "$fixture/public/current")" == "$before" ]]
# 다른 버전의 JSON을 연결해도 이전 배포를 보존해야 한다.
if bash "$fixture/publish.sh" "$fixture/$second" "$hash2" "$fixture/$first.json"; then exit 1; fi
[[ "$(readlink "$fixture/public/current")" == "$before" ]]
bash "$fixture/publish.sh" "$fixture/$second" "$hash2" "$fixture/$second.json"
[[ "$(readlink "$fixture/public/current")" == "releases/$second" ]]
cmp "$fixture/$first" "$fixture/public/releases/$first/app.exe"
cmp "$fixture/$second.json" "$fixture/public/current/latest.json"
# 같은 버전의 파일을 재작성한 경우도 공개본을 바꾸지 않는다.
printf 'MZ-tampered' > "$fixture/$second"
hash3=$(sha256sum "$fixture/$second" | cut -d ' ' -f 1)
python3 - "$fixture/$second.json" "$fixture/$second" "$hash3" <<'PY'
import json, pathlib, sys
p = pathlib.Path(sys.argv[1]); data = json.loads(p.read_text()); data.update(sha256=sys.argv[3], bytes=pathlib.Path(sys.argv[2]).stat().st_size); p.write_text(json.dumps(data))
PY
if bash "$fixture/publish.sh" "$fixture/$second" "$hash3" "$fixture/$second.json"; then exit 1; fi
[[ "$(sha256sum "$fixture/public/current/app.exe" | cut -d ' ' -f 1)" == "$hash2" ]]
printf '게시 성공·잘못된 해시·JSON 불일치·원자적 전환·버전 재사용 거부 통과\n'
