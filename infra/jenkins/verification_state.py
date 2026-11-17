"""배포 job과 분리된 후속 job이 전체 검증을 끝냈을 때만 기준을 기록한다."""

import argparse
import json
import os
from pathlib import Path
import re
import tempfile


def read(path):
    try:
        value = json.loads(Path(path).read_text(encoding="utf-8"))
        revision = value["revision"]
        return revision if value["schemaVersion"] == 1 and re.fullmatch(r"[0-9a-f]{40}", revision) else ""
    except (OSError, ValueError, KeyError, TypeError):
        return ""


def record(path, revision):
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("INVALID_VERIFIED_REVISION")
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, temporary = tempfile.mkstemp(prefix=".verified-", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as stream:
            json.dump({"schemaVersion": 1, "revision": revision}, stream)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("read", "record", "pending", "schedule"))
    parser.add_argument("revision", nargs="?", default="")
    args = parser.parse_args()
    name = "pending.json" if args.command in ("pending", "schedule") else "develop.json"
    path = Path(os.environ.get("JOBIS_STATE_ROOT", "/var/lib/jobis")) / "ci-verification" / name
    if args.command in ("read", "pending"):
        print(read(path))
    else:
        record(path, args.revision)
