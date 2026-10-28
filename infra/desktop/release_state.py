"""Linux CI의 버전 예약과 불변 산출물 검증. 비밀 값은 입력받지 않는다."""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.request import urlopen

ORIGIN = "https://k15b103.p.ssafy.io:28443"


def sequence(version):
    match = re.fullmatch(r"0\.1\.0-preview\.(0|[1-9][0-9]*)", version)
    if not match or int(match[1]) > 65535:
        raise ValueError("INVALID_PREVIEW_VERSION")
    return int(match[1])


def revision_value(revision):
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("INVALID_SOURCE_REVISION")
    return revision


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def atomic_json(path, data):
    path = Path(path)
    fd, temporary = tempfile.mkstemp(prefix=".state-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(data, stream, ensure_ascii=False, indent=2)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        directory = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def reserve(state_root, release_root, revision):
    revision_value(revision)
    root = Path(state_root)
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    with (root / ".version.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path = root / "versions.json"
        state = read_json(path) if path.exists() else {
            "schemaVersion": 1, "lastNumber": 221, "revisions": {}
        }
        if state["schemaVersion"] != 1 or type(state["lastNumber"]) is not int:
            raise ValueError("INVALID_VERSION_STATE")
        numbers = []
        for sha, version in state["revisions"].items():
            revision_value(sha)
            numbers.append(sequence(version))
        if len(set(numbers)) != len(numbers) or max([221, *numbers]) > state["lastNumber"]:
            raise ValueError("INVALID_VERSION_STATE")
        published = [sequence(read_json(p)["version"])
                     for p in Path(release_root).glob("releases/*/latest.json")]
        if revision in state["revisions"]:
            return state["revisions"][revision]
        number = max([state["lastNumber"], *published]) + 1
        version = f"0.1.0-preview.{number}"
        sequence(version)
        state["lastNumber"] = number
        state["revisions"][revision] = version
        atomic_json(path, state)
        return version


def verify(folder, revision, version):
    revision_value(revision)
    sequence(version)
    folder = Path(folder)
    info, manifest = read_json(folder / "build-info.json"), read_json(folder / "latest.json")
    name = f"Jobis-Web-Preview-{version}-{revision[:8]}-x64.exe"
    artifact = folder / name
    if artifact.is_symlink() or not artifact.is_file():
        raise ValueError("INVALID_ARTIFACT")
    if info["sourceRevision"] != revision or info["version"] != version or info["artifact"] != name:
        raise ValueError("BUILD_IDENTITY_MISMATCH")
    if info.get("windowsVersion") != f"0.1.0.{sequence(version)}":
        raise ValueError("WINDOWS_VERSION_MISMATCH")
    with artifact.open("rb") as stream:
        if stream.read(2) != b"MZ":
            raise ValueError("INVALID_WINDOWS_FILE")
        stream.seek(0)
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    expected = dict(schemaVersion=1, channel="preview", platform="win32", arch="x64",
                    version=version, downloadUrl=f"{ORIGIN}/downloads/web-preview/{name}",
                    bytes=artifact.stat().st_size, sha256=digest)
    if manifest != expected or info["sha256"] != digest or info["bytes"] != expected["bytes"]:
        raise ValueError("ARTIFACT_METADATA_MISMATCH")
    return manifest


def check_publish(manifest, release_root):
    current = Path(release_root) / "current/latest.json"
    if not current.exists():
        return
    old = read_json(current)
    if sequence(old["version"]) > sequence(manifest["version"]):
        raise ValueError("STALE_DESKTOP_RELEASE")
    if old["version"] == manifest["version"] and old != manifest:
        raise ValueError("VERSION_ALREADY_PUBLISHED")


def check_web(revision):
    with urlopen(f"{ORIGIN}/.well-known/jobis-release.json", timeout=15) as response:
        data = json.load(response)
    if data != {"revision": revision, "environment": "dev"}:
        raise ValueError("DEPLOYED_WEB_REVISION_MISMATCH")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["reserve", "verify", "publish-check"])
    parser.add_argument("folder")
    parser.add_argument("release_root")
    parser.add_argument("revision")
    parser.add_argument("version", nargs="?")
    args = parser.parse_args()
    if args.command == "reserve":
        print(reserve(args.folder, args.release_root, args.revision))
    else:
        manifest = verify(args.folder, args.revision, args.version)
        if args.command == "publish-check":
            check_publish(manifest, args.release_root)
            check_web(args.revision)
        print(manifest["sha256"])
