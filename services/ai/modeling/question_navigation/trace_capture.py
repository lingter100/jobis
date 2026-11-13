"""격리된 평가 컨텍스트의 진단 Trace. 학습 정답 생성·개인정보 정제기는 아니다."""

import argparse
import hashlib
import json
import re
import stat
import uuid
import zipfile
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path, PurePosixPath

MAX_BYTES = 200 * 1024 * 1024
MAX_FILES = 10_000


def private_destination(path):
    path = Path(path).resolve()
    markers = [parent / ".git" for parent in [path, *path.parents]]
    if any(marker.is_file() or (marker / "HEAD").is_file() for marker in markers):
        raise ValueError("TRACE_MUST_BE_OUTSIDE_GIT")
    if path.exists():
        raise FileExistsError(path)
    return path


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


@asynccontextmanager
async def record_trace(context, output_root):
    """로그인 완료 뒤 호출한다. 다른 사이트 탭을 공유하는 MCP 컨텍스트에 사용하지 않는다."""
    if len(context.pages) > 1:
        raise ValueError("DEDICATED_CONTEXT_REQUIRED")
    folder = private_destination(Path(output_root) / uuid.uuid4().hex)
    folder.mkdir(parents=True, mode=0o700)
    metadata = {
        "purpose": "diagnostic_evaluation",
        "sensitive_raw": True,
        "redaction_verified": False,
        "training_use": "not_approved",
        "capture_status": "starting",
        "workflow_outcome": "unverified",
    }
    write_json(folder / "manifest.json", metadata)
    await context.tracing.start(screenshots=True, snapshots=True, sources=False)
    failed = False
    try:
        yield folder
    except BaseException as error:
        failed = True
        metadata["execution_error_type"] = type(error).__name__
        raise
    finally:
        try:
            await context.tracing.stop(path=str(folder / "trace.zip"))
            archive = folder / "trace.zip"
            with archive.open("rb") as stream:
                sha256 = hashlib.file_digest(stream, "sha256").hexdigest()
            metadata.update(
                capture_status="saved",
                trace_sha256=sha256,
                trace_bytes=archive.stat().st_size,
            )
        except Exception as error:
            metadata.update(capture_status="failed", capture_error_type=type(error).__name__)
            if not failed:
                raise
        finally:
            write_json(folder / "manifest.json", metadata)


def unpack_trace(archive_path, output, *, trace_members_only=False):
    """ZIP 경로·용량을 검사하고 그대로 풀며, 내용 없는 진단 집계만 반환한다."""
    output = private_destination(output)
    with zipfile.ZipFile(archive_path) as archive:
        entries = archive.infolist()
        selected = [entry for entry in entries if entry.filename.endswith(".trace")] if trace_members_only else entries
        if len(entries) > MAX_FILES or sum(entry.file_size for entry in selected) > MAX_BYTES:
            raise ValueError("TRACE_TOO_LARGE")
        if trace_members_only and not selected:
            raise ValueError("TRACE_EVENTS_MISSING")
        names = set()
        for entry in entries:
            name = entry.filename
            parts = PurePosixPath(name).parts
            unsafe = (
                not parts
                or name.startswith("/")
                or "\\" in name
                or ":" in name
                or ".." in parts
                or any(part.endswith((".", " ")) for part in parts)
                or any(re.match(r"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)", part, re.IGNORECASE) for part in parts)
                or stat.S_ISLNK(entry.external_attr >> 16)
                or entry.flag_bits & 1
            )
            if unsafe or name.casefold() in names:
                raise ValueError("UNSAFE_TRACE_ARCHIVE")
            names.add(name.casefold())
        output.mkdir(parents=True, mode=0o700)
        files, events, methods = [], Counter(), Counter()
        for entry in selected:
            target = output.joinpath(*PurePosixPath(entry.filename).parts)
            if entry.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            raw = archive.read(entry)
            with target.open("xb") as stream:
                stream.write(raw)
            files.append({"path": entry.filename, "size": len(raw), "sha256": hashlib.sha256(raw).hexdigest()})
            if entry.filename.endswith(".trace"):
                for line in raw.decode("utf-8").split("\n"):
                    if not line.strip():
                        continue
                    event = json.loads(line)
                    kind = event.get("type", "unknown")
                    # params/URL/DOM/console/입력값은 집계 결과에 복사하지 않는다.
                    events[
                        kind
                        if kind in {"before", "after", "frame-snapshot", "screencast-frame", "context-options"}
                        else "other"
                    ] += 1
                    if kind == "before":
                        method = event.get("method")
                        methods[
                            method
                            if method
                            in {"click", "fill", "press", "goto", "selectOption", "check", "uncheck", "setInputFiles"}
                            else "other"
                        ] += 1
        return {
            "scope": "trace_members_only" if trace_members_only else "full_archive",
            "ignored_members": len(entries) - len(selected),
            "files": files,
            "event_counts": dict(events),
            "action_counts": dict(methods),
            "sensitive_raw": True,
            "redaction_verified": False,
            "training_use": "not_approved",
        }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--trace", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    report = unpack_trace(args.trace, args.out)
    # ZIP이 자체 manifest 이름을 포함할 수 있으므로 별도 고정 파일을 덮어쓰지 않는다.
    with (args.out / ("inspection-" + uuid.uuid4().hex + ".json")).open("x", encoding="utf-8") as stream:
        json.dump(report, stream, ensure_ascii=False, indent=2)
    print(
        json.dumps(
            {"files": len(report["files"]), "events": report["event_counts"], "training_use": report["training_use"]}
        )
    )


if __name__ == "__main__":
    main()
