import asyncio
import json
import zipfile

import pytest

from modeling.question_navigation.trace_capture import record_trace, unpack_trace


def test_trace_member_mode_skips_resources_without_raising_full_archive_limit(tmp_path, monkeypatch):
    monkeypatch.setattr("modeling.question_navigation.trace_capture.MAX_BYTES", 100)
    archive = tmp_path / "large-resources.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("trace.trace", '{"type":"context-options"}\n')
        z.writestr("resources/large.bin", b"x" * 200)
    with pytest.raises(ValueError, match="TRACE_TOO_LARGE"):
        unpack_trace(archive, tmp_path / "full")
    report = unpack_trace(archive, tmp_path / "selected", trace_members_only=True)
    assert report["scope"] == "trace_members_only" and report["ignored_members"] == 1
    assert [x["path"] for x in report["files"]] == ["trace.trace"]
    assert not (tmp_path / "selected/resources").exists()
    assert not report["redaction_verified"] and report["training_use"] == "not_approved"


@pytest.mark.parametrize("fault,code", [
    ("missing", "TRACE_EVENTS_MISSING"),
    ("large_trace", "TRACE_TOO_LARGE"),
    ("unsafe_ignored", "UNSAFE_TRACE_ARCHIVE"),
    ("duplicate", "UNSAFE_TRACE_ARCHIVE"),
])
def test_selective_trace_read_preserves_bounds_and_archive_checks(tmp_path, monkeypatch, fault, code):
    monkeypatch.setattr("modeling.question_navigation.trace_capture.MAX_BYTES", 100)
    archive = tmp_path / "invalid.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr("trace.trace" if fault != "missing" else "only.bin", b" " * (101 if fault == "large_trace" else 1))
        if fault == "unsafe_ignored":
            z.writestr("../ignored.bin", b"x")
        if fault == "duplicate":
            z.writestr("TRACE.TRACE", b"x")
    with pytest.raises(ValueError, match=code):
        unpack_trace(archive, tmp_path / "out", trace_members_only=True)
    assert not (tmp_path / "out").exists()


def test_trace_unpack_rejects_escape_and_preserves_existing_data(tmp_path):
    for i, name in enumerate(["../escape", "C:/escape", "resources/CON.txt", "..\\escape"]):
        archive = tmp_path / f"bad-{i}.zip"
        with zipfile.ZipFile(archive, "w") as z:
            z.writestr(name, b"private")
        out = tmp_path / f"bad-out-{i}"
        with pytest.raises(ValueError, match="UNSAFE_TRACE_ARCHIVE"):
            unpack_trace(archive, out)
        assert not out.exists()


def test_trace_inspection_does_not_copy_field_values_or_approve_training(tmp_path):
    archive = tmp_path / "trace.zip"
    with zipfile.ZipFile(archive, "w") as z:
        z.writestr(
            "trace.trace",
            json.dumps({"type": "before", "method": "fill", "params": {"value": "private-answer"}}) + "\n",
        )
    output = tmp_path / "unpacked"
    report = unpack_trace(archive, output)
    assert report["action_counts"] == {"fill": 1}
    assert "private-answer" not in json.dumps(report)
    assert "private-answer" in (output / "trace.trace").read_text()
    assert report["training_use"] == "not_approved" and not report["redaction_verified"]
    with pytest.raises(FileExistsError):
        unpack_trace(archive, output)


def test_failed_workflow_still_saves_trace_without_marking_success(tmp_path):
    class Tracing:
        async def start(self, **options):
            assert options == {"screenshots": True, "snapshots": True, "sources": False}

        async def stop(self, path):
            with zipfile.ZipFile(path, "w") as z:
                z.writestr("trace.trace", "")

    class Context:
        pages = ()
        tracing = Tracing()

    async def run():
        async with record_trace(Context(), tmp_path) as folder:
            assert folder.exists()
            raise RuntimeError("workflow failed")

    with pytest.raises(RuntimeError, match="workflow failed"):
        asyncio.run(run())
    manifest = json.loads(next(tmp_path.glob("*/manifest.json")).read_text())
    assert manifest["capture_status"] == "saved"
    assert manifest["workflow_outcome"] == "unverified"
    assert manifest["execution_error_type"] == "RuntimeError"


def test_shared_context_and_git_output_rejected(tmp_path):
    class Shared:
        pages = (1, 2)

    async def run():
        async with record_trace(Shared(), tmp_path):
            pytest.fail("must reject")

    with pytest.raises(ValueError, match="DEDICATED_CONTEXT_REQUIRED"):
        asyncio.run(run())
    (tmp_path / ".git").mkdir()
    (tmp_path / ".git" / "HEAD").write_text("ref: refs/heads/test\n")
    with pytest.raises(ValueError, match="TRACE_MUST_BE_OUTSIDE_GIT"):
        unpack_trace(tmp_path / "unused.zip", tmp_path / "out")
