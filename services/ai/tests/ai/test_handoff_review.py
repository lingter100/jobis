"""별도 요청 상태와 재전송 충돌을 검수하고 자동 게시하지 않는다."""

import copy
import json

import pytest
from conftest import NOW
from handoff_fixtures import save_manifest, write_handoff
from pydantic import ValidationError

from app.ai.handoff_bundle import BundleError, load_bundle
from app.ai.handoff_review import RequestRegistry, review_bundle


def review(root, registry):
    return review_bundle(load_bundle(root), RequestRegistry.model_validate(registry), allow_synthetic=True, now=NOW)


def test_full_cpu_connection_preserves_raw_without_service_write(tmp_path, case):
    root, _, registry, _ = write_handoff(tmp_path, [case])
    original = copy.deepcopy(registry)
    report = review(root, registry)
    assert report["counts"] == {"candidate": 1} and not report["needs_attention"]
    assert not report["publication_allowed"] and not report["training_allowed"] and not report["persisted_to_service"]
    assert report["rows"][0]["result"]["audit"]["record"]["raw"] == case[0]["raw"]
    assert registry == original


def test_synthetic_cannot_be_accidentally_accepted_as_real(tmp_path, case):
    root, _, registry, _ = write_handoff(tmp_path, [case])
    with pytest.raises(BundleError, match="SYNTHETIC_NOT_ALLOWED"):
        review_bundle(load_bundle(root), RequestRegistry.model_validate(registry))


@pytest.mark.parametrize(
    "change,code",
    [("state", "CANCELLED"), ("current_snapshot_id", "STALE_SNAPSHOT"), ("deadline_at", "REQUEST_EXPIRED")],
)
def test_current_registry_wins_over_producer_bundle(tmp_path, case, change, code):
    root, _, registry, _ = write_handoff(tmp_path, [case])
    registry["requests"][0][change] = {
        "state": "cancelled",
        "current_snapshot_id": "newer",
        "deadline_at": NOW.isoformat(),
    }[change]
    row = review(root, registry)["rows"][0]
    assert code in {i["code"] for i in row["result"]["issues"]}
    assert row["result"]["payload"] is None


def test_unregistered_and_unreturned_requests_are_both_visible(tmp_path, case):
    root, _, registry, _ = write_handoff(tmp_path, [case])
    registry["requests"][0]["request_id"] = "not-returned"
    report = review(root, registry)
    assert report["missing_request_ids"] == ["not-returned"]
    assert report["rows"][0]["issues"][0]["code"] == "REQUEST_NOT_REGISTERED"


def test_duplicate_registry_ids_are_rejected(tmp_path, case):
    _, _, registry, _ = write_handoff(tmp_path, [case])
    registry["requests"].append(copy.deepcopy(registry["requests"][0]))
    with pytest.raises(ValidationError):
        RequestRegistry.model_validate(registry)


@pytest.mark.parametrize("conflicting", [False, True])
def test_retries_detect_exact_duplicates_and_quarantine_both_conflicting_results(tmp_path, case, conflicting):
    retry = copy.deepcopy(case)
    retry[1]["request_id"] = "retry-2"
    if conflicting:
        raw = json.loads(retry[0]["raw"])
        raw["title"]["value"] = "다른 제목 해석"
        retry[0]["raw"] = json.dumps(raw, ensure_ascii=False)
        retry[0]["label"]["title"]["value"] = "다른 제목 해석"
    root, _, registry, _ = write_handoff(tmp_path, [case, retry])
    report = review(root, registry)
    assert report["counts"] == ({"conflict": 2} if conflicting else {"candidate": 1, "duplicate": 1})
    if conflicting:
        assert all(row["result"]["payload"] is None for row in report["rows"])
    else:
        assert report["rows"][1]["duplicate_of"] == case[1]["request_id"]
        assert report["rows"][1]["result"]["payload"] is None


def test_missing_receipt_is_review_without_fabricating_one(tmp_path, case):
    root, manifest, registry, _ = write_handoff(tmp_path, [case])
    manifest["samples"][0]["receipt"] = None
    manifest["artifact_files"]["prompt"] = None
    save_manifest(root, manifest)
    report = review(root, registry)
    assert report["counts"] == {"needs_review": 1}
    assert report["rows"][0]["result"]["audit"]["receipt"] is None


@pytest.mark.parametrize("part", ["run", "artifact", "snapshot"])
def test_bundle_cannot_select_its_own_execution_identity(tmp_path, case, part):
    root, manifest, registry, _ = write_handoff(tmp_path, [case])
    if part == "run":
        manifest["run_id"] = "different"
    elif part == "artifact":
        manifest["artifact"]["model_revision"] = "f" * 40
    else:
        registry["requests"][0]["snapshot"]["normalizer_version"] = "different"
    save_manifest(root, manifest)
    report = review(root, registry)
    assert report["counts"] == {"failed": 1}


def test_failure_is_not_removed_from_denominator(tmp_path, case):
    case[0].update(status="failed", error="합성 생산자 오류")
    root, _, registry, _ = write_handoff(tmp_path, [case])
    report = review(root, registry)
    assert report["counts"] == {"failed": 1} and report["needs_attention"]
    assert report["rows"][0]["result"]["audit"]["record"]["error"] == "합성 생산자 오류"
