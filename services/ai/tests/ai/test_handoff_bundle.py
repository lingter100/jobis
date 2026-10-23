"""누락·변조·경로 이탈을 모델 호출 없이 검사한다."""

import hashlib

import pytest
from handoff_fixtures import save_manifest, write_handoff, write_json

from app.ai.handoff_bundle import BundleError, load_bundle


def test_bundle_verifies_original_files_without_modifying_them(tmp_path, case):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    before = {p.relative_to(root): p.read_bytes() for p in root.rglob("*") if p.is_file()}
    loaded = load_bundle(root)
    assert loaded.manifest.bundle_id == manifest["bundle_id"] and not loaded.issues
    assert loaded.samples[0].record["raw"] == case[0]["raw"]
    assert before == {p.relative_to(root): p.read_bytes() for p in root.rglob("*") if p.is_file()}


@pytest.mark.parametrize(
    "path", ["../secret", "/etc/passwd", "C:/secret", "a\\b", "a/../b", "a//b", "CON.txt", "a.txt:stream", "a."]
)
def test_manifest_cannot_read_outside_bundle(tmp_path, case, path):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    manifest["samples"][0]["record"]["path"] = path
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="INVALID_BUNDLE"):
        load_bundle(root)


@pytest.mark.parametrize("mode", ["missing", "changed", "shorter", "wrong_hash"])
def test_file_integrity_failures_reject_entire_bundle(tmp_path, case, mode):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    ref = manifest["samples"][0]["record"]
    path = root / ref["path"]
    if mode == "missing":
        path.unlink()
    elif mode == "changed":
        path.write_bytes(b"x" * ref["size_bytes"])
    elif mode == "shorter":
        path.write_bytes(b"{}")
    else:
        ref["sha256"] = "0" * 64
        save_manifest(root, manifest)
    with pytest.raises(BundleError) as error:
        load_bundle(root)
    assert error.value.code in {"FILE_MISSING", "FILE_HASH_MISMATCH"}


def test_symlink_cannot_smuggle_external_file(tmp_path, case):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    path = root / manifest["samples"][0]["record"]["path"]
    outside = tmp_path / "outside.json"
    outside.write_bytes(path.read_bytes())
    path.unlink()
    try:
        path.symlink_to(outside)
    except OSError:
        pytest.skip("이 Windows 계정에 symlink 생성 권한 없음; Linux CI에서 실제 검사")
    with pytest.raises(BundleError, match="UNSAFE_PATH"):
        load_bundle(root)


def test_duplicate_request_ids_are_not_silently_overwritten(tmp_path, case):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    manifest["samples"].append(manifest["samples"][0])
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="INVALID_BUNDLE"):
        load_bundle(root)


@pytest.mark.parametrize("role", ["prompt", "schema", "sampling"])
def test_artifact_files_must_match_declared_artifact(tmp_path, case, role):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    manifest["artifact"]["config_sha256" if role == "sampling" else role + "_sha256"] = "f" * 64
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="ARTIFACT_HASH_MISMATCH"):
        load_bundle(root)


def test_incomplete_legacy_handoff_is_inspectable_not_certified(tmp_path, case):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    manifest["artifact_files"]["prompt"] = None
    manifest["samples"][0]["receipt"] = None
    save_manifest(root, manifest)
    loaded = load_bundle(root)
    assert loaded.samples[0].receipt is None
    assert loaded.issues[0]["code"] == "ARTIFACT_FILE_MISSING"


def test_images_are_verified_as_bytes_not_ocr_claims(tmp_path, case):
    image = b"\x89PNG\r\n\x1a\nsynthetic binary hash fixture"
    case[1]["snapshot"]["images"] = [{"image_id": "capture", "sha256": hashlib.sha256(image).hexdigest()}]
    root, manifest, _, _ = write_handoff(tmp_path, [case], image_bytes={"capture": image})
    assert load_bundle(root).samples[0].snapshot["images"]
    manifest["samples"][0]["images"] = []
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="IMAGE_MANIFEST_MISMATCH"):
        load_bundle(root)


def test_strict_json_rejects_ambiguous_manifest_and_record(tmp_path, case):
    root, manifest, _, _ = write_handoff(tmp_path, [case])
    path = root / "manifest.json"
    path.write_text('{"bundle_id":"a","bundle_id":"b"}', encoding="utf-8")
    with pytest.raises(BundleError, match="INVALID_JSON"):
        load_bundle(root)
    save_manifest(root, manifest)
    manifest["samples"][0]["record"] = write_json(root, "bad.json", ["not object"])
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="INVALID_JSON"):
        load_bundle(root)


def test_limits_stop_reading_even_when_manifest_claims_small_size(tmp_path, case, monkeypatch):
    import app.ai.handoff_bundle as module

    root, manifest, _, _ = write_handoff(tmp_path, [case])
    monkeypatch.setattr(module, "MAX_BUNDLE_BYTES", 10)
    with pytest.raises(BundleError, match="FILE_TOO_LARGE"):
        load_bundle(root)
    monkeypatch.setattr(module, "MAX_BUNDLE_BYTES", 64_000_000)
    manifest["samples"][0]["record"]["size_bytes"] = 1
    save_manifest(root, manifest)
    with pytest.raises(BundleError, match="FILE_TOO_LARGE"):
        load_bundle(root)
