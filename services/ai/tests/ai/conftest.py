"""CPU 소비 계약의 합성 fixture. 실제 실행 인증이나 학습 정답이 아니다."""

import copy
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

FIXTURE = Path(__file__).parents[1] / "fixtures/ai/v3_intake.synthetic.json"
NOW = datetime(2026, 10, 23, tzinfo=UTC)


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def canonical(value):
    return digest(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False))


def refresh(case):
    """합성 시험에서만 독립 실행 기록을 구성한다. 운영 결과의 소급 인증 도구가 아니다."""
    record, request, receipt = case
    snapshot = request["snapshot"]
    for doc in snapshot["documents"]:
        doc["sha256"] = digest(doc["text"])
    snapshot["content_sha256"] = canonical(
        {
            key: snapshot[key]
            for key in (
                "documents",
                "links",
                "observed_attributes",
                "scope",
                "completeness",
                "unread_reasons",
            )
        }
    )
    request["current_snapshot_id"] = snapshot["snapshot_id"]
    request["current_content_sha256"] = snapshot["content_sha256"]
    request["expected_artifact"]["config_sha256"] = canonical(record["sampling"])
    receipt.update(
        request_id=request["request_id"],
        artifact=copy.deepcopy(request["expected_artifact"]),
        raw_sha256=digest(record["raw"]),
        label_sha256=canonical(record["label"]),
        input_sha256=canonical(
            {
                "source_id": request["source_id"],
                "posting_ref": request["posting_ref"],
                "position_ref": request["position_ref"],
                "snapshot_id": snapshot["snapshot_id"],
                "content_sha256": snapshot["content_sha256"],
                "normalizer_version": snapshot["normalizer_version"],
                "observed_at": snapshot["observed_at"],
                "images": snapshot["images"],
                "visibility": request["visibility"],
            }
        ),
    )
    return case


@pytest.fixture
def case():
    source = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert source["fixture_kind"] == "synthetic_contract_example_not_gold"
    raw = source["raw_label"]
    label = copy.deepcopy(raw)
    for e in label["evidence"]:
        e["kind"] = e.pop("source")
        e.update(document_id="body", start=source["text"].index(e["quote"]), verified=True)
        e["end"] = e["start"] + len(e["quote"])
    record = {
        "id": 7,
        "split": "synthetic",
        "model": "synthetic/model",
        "prompt_version": "teacher-v3.1",
        "sampling": {"temperature": 0.0, "max_tokens": 6144},
        "finish_reason": "stop",
        "raw": json.dumps(raw, ensure_ascii=False),
        "label": label,
        "status": "ok",
        "error": None,
        "sec_per_item": 1.25,
        "prompt_tokens": 100,
        "output_tokens": 200,
    }
    request = {
        "request_id": "request-1",
        "source_id": "synthetic",
        "posting_ref": "7",
        "position_ref": None,
        "visibility": "public",
        "state": "active",
        "deadline_at": None,
        "requested_fields": ["company", "title", "positions", "schedule", "apply_link"],
        "expected_artifact": {
            "schema_version": "posting-extract.v3",
            "prompt_version": "teacher-v3.1",
            "model_id": "synthetic/model",
            "code_revision": "a" * 40,
            "model_revision": "b" * 40,
            "prompt_sha256": "c" * 64,
            "schema_sha256": "d" * 64,
            "config_sha256": "0" * 64,
        },
        "snapshot": {
            "snapshot_id": "snapshot-1",
            "content_sha256": "0" * 64,
            "normalizer_version": "synthetic-v1",
            "observed_at": "2026-10-23T09:00:00+09:00",
            "scope": "posting",
            "completeness": "complete",
            "documents": [{"document_id": "body", "text": source["text"], "sha256": "0" * 64}],
            "links": [
                {
                    "link_id": "apply-1",
                    "document_id": "body",
                    "href": "https://example.com/jobs/7/apply",
                    "purpose": "application",
                    "allowed": True,
                }
            ],
            "observed_attributes": [],
            "unread_reasons": [],
            "images": [],
        },
    }
    return refresh((record, request, {"receipt_version": "posting-intake.v1", "run_id": "synthetic-run"}))
