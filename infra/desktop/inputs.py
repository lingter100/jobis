"""앱 입력과 실제 공개 파일을 함께 대조한다. 비밀·입력 해시는 공개하지 않는다."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PATHS = ("apps/web", "apps/desktop", "services/runner/src",
         "services/ai/app/ai/form_dom_reader.js", "infra/desktop", ".dockerignore", ".gitattributes")
KEYS = ("GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_DESKTOP_CLIENT_ID", "GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET")


def signature(revision, env_file, repo=ROOT):
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("INVALID_REVISION")
    tree = subprocess.check_output(["git", "ls-tree", "-rz", revision, "--", *PATHS], cwd=repo)
    if not tree:
        raise ValueError("EMPTY_DESKTOP_INPUTS")
    values = {}
    for line in Path(env_file).read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key in KEYS:
            if key in values:
                raise ValueError("DUPLICATE_OAUTH_CONFIG")
            values[key] = value.rstrip("\r")
    if any(not values.get(key) for key in KEYS):
        raise ValueError("MISSING_OAUTH_CONFIG")
    values["PUBLIC_ORIGIN"] = f"https://{os.environ.get('DEPLOY_HOST', 'k15b103.p.ssafy.io')}:28443"
    return hashlib.sha256(tree + b"\0" + json.dumps(values, sort_keys=True).encode()).hexdigest()


def atomic_json(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temporary = tempfile.mkstemp(prefix=".inputs-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump(data, stream, sort_keys=True)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def required(revision, state, public, env_file, repo=ROOT):
    try:
        previous = read(Path(state) / "published-inputs.json")
        manifest = read(Path(public) / "current/latest.json")
        artifact = Path(public) / "current/app.exe"
        if previous["schemaVersion"] != 1 or previous["manifest"] != manifest:
            return True
        if not re.fullmatch(r"[0-9a-f]{40}", previous["sourceRevision"]):
            return True
        if previous["signature"] != signature(revision, env_file, repo):
            return True
        with artifact.open("rb") as stream:
            if stream.read(2) != b"MZ":
                return True
            stream.seek(0)
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        return artifact.stat().st_size != manifest["bytes"] or digest != manifest["sha256"]
    except (OSError, ValueError, KeyError, TypeError, subprocess.CalledProcessError):
        return True


def stamp(revision, result, env_file):
    atomic_json(Path(result) / "inputs.json", {"schemaVersion": 1, "sourceRevision": revision,
                                             "signature": signature(revision, env_file)})


def verified_input(revision, result, env_file):
    data = read(Path(result) / "inputs.json")
    if data != {"schemaVersion": 1, "sourceRevision": revision, "signature": signature(revision, env_file)}:
        raise ValueError("CACHED_DESKTOP_INPUTS_MISMATCH_NEW_COMMIT_REQUIRED")
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("required", "stamp", "verify", "published"))
    parser.add_argument("revision")
    parser.add_argument("state")
    parser.add_argument("public")
    parser.add_argument("env_file")
    args = parser.parse_args()
    if args.command == "required":
        print("true" if required(args.revision, args.state, args.public, args.env_file) else "false")
    elif args.command == "stamp":
        stamp(args.revision, args.state, args.env_file)
    else:
        data = verified_input(args.revision, args.state, args.env_file)
        if args.command == "published":
            data["manifest"] = read(Path(args.state) / "latest.json")
            atomic_json(Path(args.public) / "published-inputs.json", data)
