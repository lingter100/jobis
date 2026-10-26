"""실행 ID 없는 인계 검수의 합성 회귀. 실공고·인계 파일은 포함하지 않는다."""

import copy
import json

import pytest
from conftest import digest
from handoff_fixtures import save_manifest, write_handoff, write_json
from pydantic import ValidationError

from app.ai.handoff_bundle import BundleError, UnboundManifest, load_bundle
from app.ai.handoff_cli import main
from app.ai.handoff_review import RequestRegistry, review_bundle
from app.ai.intake_contract import IntakeRequest, Snapshot, snapshot_sha256
from app.ai.unbound_review import review_unbound_bundle


def unbound(tmp_path, case):
    root, manifest, registry, registry_path = write_handoff(tmp_path, [case])
    manifest.update(binding="unbound", run_id=None)
    sample = manifest["samples"][0]
    sample.update(sample_id="sample-0", request_id=None, receipt=None)
    snapshot = json.loads((root / sample["snapshot"]["path"]).read_text(encoding="utf-8"))
    snapshot.update(snapshot_id=None, observed_at=None, normalizer_version=None, completeness="unknown")
    snapshot["content_sha256"] = snapshot_sha256(snapshot)
    sample["snapshot"] = write_json(root, sample["snapshot"]["path"], snapshot)
    save_manifest(root, manifest)
    return root, manifest, registry, registry_path


def inspect(root):
    return review_unbound_bundle(load_bundle(root, allow_unbound=True), allow_synthetic=True)


def test_no_ids_no_receipt_no_service_candidate_and_exact_raw(tmp_path, case):
    case[0]["raw"] = json.dumps(json.loads(case[0]["raw"]), ensure_ascii=False, indent=2).replace("\n", "\r\n")
    root, manifest, registry, _ = unbound(tmp_path, case)
    loaded = load_bundle(root, allow_unbound=True)
    before = copy.deepcopy(loaded.samples)
    report = inspect(root)
    row = report["rows"][0]
    assert report["run_id"] is None and report["registry_sha256"] is None
    assert report["counts"] == {"needs_review": 1}
    assert row["request_id"] is None and row["audit"]["receipt"] is None
    assert row["audit"]["record"]["raw"] == case[0]["raw"]
    assert loaded.samples == before
    assert row["payload"] is None and not row["candidate_valid"]
    assert not row["draft_ready"] and not report["publication_allowed"] and not report["training_allowed"]
    assert "idempotency_key" not in row and "input_sha256" not in row
    with pytest.raises(BundleError, match="UNBOUND_REVIEW_REQUIRED"):
        load_bundle(root)
    with pytest.raises(BundleError, match="UNBOUND_REVIEW_REQUIRED"):
        review_bundle(loaded, RequestRegistry.model_validate(registry), allow_synthetic=True)
    with pytest.raises(ValidationError):
        Snapshot.model_validate(loaded.samples[0].snapshot)
    registry["requests"][0]["request_id"] = None
    with pytest.raises(ValidationError):
        IntakeRequest.model_validate(registry["requests"][0])
    assert manifest["samples"][0]["receipt"] is None


@pytest.mark.parametrize("status,finish", [("failed", "length"), ("ok", "length"), ("failed", "stop")])
def test_failed_truncated_rows_retained_with_null_label(tmp_path, case, status, finish):
    case[0].update(status=status, finish_reason=finish, label=None, raw='{ "unfinished":', error=None)
    root, *_ = unbound(tmp_path, case)
    report = inspect(root)
    assert report["counts"] == {"failed": 1}
    row = report["rows"][0]
    assert row["audit"]["record"]["label"] is None
    assert row["text_spans"] == [] and row["questions"] is None


@pytest.mark.parametrize("wrong_utf16", [False, True])
def test_unicode_codepoint_positions_and_invalid_span(tmp_path, case, wrong_utf16):
    case[1]["snapshot"]["documents"][0]["text"] = "🙂" + case[1]["snapshot"]["documents"][0]["text"]
    for e in case[0]["label"]["evidence"]:
        e["start"] += 2 if wrong_utf16 else 1
        e["end"] += 2 if wrong_utf16 else 1
    root, *_ = unbound(tmp_path, case)
    row = inspect(root)["rows"][0]
    assert row["outcome"] == ("failed" if wrong_utf16 else "needs_review")
    assert all(x["exact_codepoint_slice"] is (not wrong_utf16) for x in row["text_spans"])


@pytest.mark.parametrize("claim_verified", [False, True])
def test_image_evidence_cannot_be_promoted(tmp_path, case, claim_verified):
    raw = json.loads(case[0]["raw"])
    raw["evidence"][0].update(source="image", quote="합성 이미지에서만 보이는 문장")
    case[0]["raw"] = json.dumps(raw, ensure_ascii=False)
    evidence = case[0]["label"]["evidence"][0]
    evidence.update(kind="image", quote=raw["evidence"][0]["quote"], document_id=None,
                    start=None, end=None, verified=claim_verified)
    case[1]["snapshot"]["images"] = [{"image_id": "synthetic-tile", "sha256": digest("synthetic image fixture")}]
    root, *_ = unbound(tmp_path, case)
    row = inspect(root)["rows"][0]
    assert row["evidence"][0]["grounding"] == "unverified"
    assert "IMAGE_EVIDENCE_UNVERIFIED" in {x["code"] for x in row["issues"]}
    assert not row["candidate_valid"]


def test_two_downgrades_preserved_and_body_questions_do_not_mean_form_complete(tmp_path, case):
    raw = json.loads(case[0]["raw"])
    raw["questions"].update(status="complete", items=[])
    case[0]["raw"] = json.dumps(raw, ensure_ascii=False)
    case[0]["label"]["questions"] = copy.deepcopy(raw["questions"])
    for key in ("title", "company_name"):
        case[0]["label"][key].update(state="unknown", value=None, evidence_ids=[])
    case[0]["stats"] = {"downgraded": 2}
    root, *_ = unbound(tmp_path, case)
    row = inspect(root)["rows"][0]
    assert row["outcome"] == "needs_review"
    assert row["downgraded_paths"] == ["title", "company_name"]
    assert row["questions"]["interpretation"] == "no_questions_in_posting_body"
    assert row["questions"]["needs_form"] and row["questions"]["form_revision"] is None
    assert not row["draft_ready"]
    assert row["audit"]["record"]["label"]["title"]["state"] == "unknown"
    assert json.loads(row["audit"]["record"]["raw"])["title"]["state"] == "known"


def test_unbound_profile_rejects_execution_ids_and_receipts(tmp_path, case):
    _, manifest, *_ = unbound(tmp_path, case)
    for change in ("run", "request", "receipt", "duplicate"):
        bad = copy.deepcopy(manifest)
        if change == "run":
            bad["run_id"] = "fabricated-run"
        elif change == "request":
            bad["samples"][0]["request_id"] = "fabricated-request"
        elif change == "receipt":
            bad["samples"][0]["receipt"] = bad["samples"][0]["record"]
        else:
            bad["samples"].append(copy.deepcopy(bad["samples"][0]))
        with pytest.raises(ValidationError):
            UnboundManifest.model_validate(bad)


def test_unbound_cli_is_explicit_and_does_not_overwrite(tmp_path, case):
    root, _, _, registry = unbound(tmp_path, case)
    report = tmp_path / "report.json"
    args = ["--bundle", str(root), "--unbound", "--report", str(report), "--allow-synthetic"]
    assert main(args) == 2
    data = report.read_bytes()
    assert main(args) == 1 and report.read_bytes() == data
    with pytest.raises(SystemExit):
        main(args + ["--requests", str(registry)])
    assert main(["--bundle", str(root), "--unbound", "--report", str(root / "bad.json")]) == 1


def test_bound_profile_not_misread_as_unbound(tmp_path, case):
    root, *_ = write_handoff(tmp_path, [case])
    with pytest.raises(BundleError, match="UNBOUND_PROFILE_REQUIRED"):
        inspect(root)


def test_synthetic_unbound_requires_explicit_opt_in(tmp_path, case):
    root, *_ = unbound(tmp_path, case)
    with pytest.raises(BundleError, match="SYNTHETIC_NOT_ALLOWED"):
        review_unbound_bundle(load_bundle(root, allow_unbound=True))


def test_content_and_file_hashes_still_checked(tmp_path, case):
    root, manifest, *_ = unbound(tmp_path, case)
    sample = manifest["samples"][0]
    path = root / sample["snapshot"]["path"]
    snapshot = json.loads(path.read_text(encoding="utf-8"))
    snapshot["documents"][0]["text"] += "변조"
    sample["snapshot"] = write_json(root, sample["snapshot"]["path"], snapshot)
    save_manifest(root, manifest)
    row = inspect(root)["rows"][0]
    assert row["outcome"] == "failed"
    assert "INPUT_HASH_MISMATCH" in {x["code"] for x in row["issues"]}
    path.write_bytes(path.read_bytes() + b" ")
    with pytest.raises(BundleError, match="FILE_"):
        inspect(root)


def test_invalid_postprocess_and_sampling_never_pass(tmp_path, case):
    root, manifest, *_ = unbound(tmp_path, case)
    sample = manifest["samples"][0]
    record = copy.deepcopy(case[0])
    record["label"]["title"]["value"] = "모델에 없던 값"
    sample["record"] = write_json(root, sample["record"]["path"], record)
    save_manifest(root, manifest)
    assert inspect(root)["rows"][0]["outcome"] == "failed"
    record = copy.deepcopy(case[0])
    record["sampling"]["max_tokens"] += 1
    sample["record"] = write_json(root, sample["record"]["path"], record)
    save_manifest(root, manifest)
    assert "SAMPLING_MISMATCH" in {i["code"] for i in inspect(root)["rows"][0]["issues"]}
