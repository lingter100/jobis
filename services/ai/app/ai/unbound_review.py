"""원장 없는 기존 결과의 CPU 검수. 요청·실행 ID나 서비스 후보를 만들지 않는다."""

import copy
from collections import Counter
from types import SimpleNamespace

from .handoff_bundle import BundleError, UnboundManifest, UnboundSnapshot
from .intake_contract import canonical_sha256, snapshot_sha256, text_sha256
from .text_grounding import validate_evidence
from .v3_payload import InvalidOutput, iter_facts, parse_raw_json, validate_label, validate_sampling


def _inspect(sample, artifact):
    record = sample.record
    snapshot = UnboundSnapshot.model_validate(sample.snapshot)
    result = {
        "sample_id": sample.sample_id,
        "request_id": None,
        "outcome": "needs_review",
        "payload": None,
        "candidate_valid": False,
        "publication_allowed": False,
        "training_allowed": False,
        "draft_ready": False,
        "issues": [],
        "evidence": [],
        "text_spans": [],
        "downgraded_paths": [],
        "questions": None,
        "audit": {"record": copy.deepcopy(record), "receipt": None},
    }

    def issue(code, path, severity="review"):
        result["issues"].append({"code": code, "path": path, "severity": severity})

    issue("PROVENANCE_INCOMPLETE", "receipt")
    issue("REQUEST_REGISTRY_UNAVAILABLE", "request_id")
    issue("INPUT_COMPLETENESS_UNCONFIRMED", "snapshot.completeness")
    try:
        if snapshot_sha256(sample.snapshot) != snapshot.content_sha256 or any(
            text_sha256(doc.text) != doc.sha256 for doc in snapshot.documents
        ):
            issue("INPUT_HASH_MISMATCH", "snapshot", "error")
        if record.get("status") != "ok" or record.get("error") is not None:
            issue("PRODUCER_FAILED", "record.status", "error")
        if record.get("finish_reason") != "stop":
            issue("OUTPUT_TRUNCATED", "record.finish_reason", "error")
        # 잘린 raw를 복구하거나 null 라벨을 빈 성공으로 바꾸지 않는다.
        if any(i["code"] in {"PRODUCER_FAILED", "OUTPUT_TRUNCATED"} for i in result["issues"]):
            result["outcome"] = "failed"
            return result
        if not isinstance(record.get("raw"), str):
            raise InvalidOutput("record.raw")
        validate_sampling(record.get("sampling"))
        raw, label = parse_raw_json(record["raw"]), record.get("label")
        validate_label(raw, raw=True)
        validate_label(label)
        if raw["schema_version"] != label["schema_version"] or label["schema_version"] != artifact.schema_version:
            raise InvalidOutput("schema_version.artifact_mismatch")
        if record.get("model") != artifact.model_id or record.get("prompt_version") != artifact.prompt_version:
            issue("ARTIFACT_MISMATCH", "record.model/prompt_version", "error")
        if artifact.config_sha256 is None:
            issue("ARTIFACT_HASH_MISSING", "artifact.config_sha256")
        elif canonical_sha256(record["sampling"]) != artifact.config_sha256:
            issue("SAMPLING_MISMATCH", "record.sampling", "error")
        originals, facts = list(iter_facts(raw)), list(iter_facts(label))
        if len(originals) != len(facts):
            raise InvalidOutput("label.postprocess_shape")
        for (path, fact, _, _), (old_path, old, _, _) in zip(facts, originals, strict=True):
            if path != old_path or not set(fact["evidence_ids"]) <= set(old["evidence_ids"]):
                raise InvalidOutput(path + ".postprocess")
            if fact != old:
                same_value = fact["value"] == old["value"] and fact["state"] == old["state"]
                downgraded = old["state"] == "known" and fact["state"] == "unknown" and fact["value"] is None
                if not (same_value or downgraded):
                    raise InvalidOutput(path + ".postprocess")
                issue("POSTPROCESS_DOWNGRADED", path)
                if downgraded:
                    result["downgraded_paths"].append(path)
        if raw["questions"]["status"] != label["questions"]["status"] or raw["issues"] != label["issues"]:
            raise InvalidOutput("label.postprocess_metadata")
        if any(raw[key]["precision"] != label[key]["precision"] for key in ("start", "end")):
            raise InvalidOutput("label.postprocess_precision")
        stats = record.get("stats", {})
        if not isinstance(stats, dict) or stats.get("downgraded") != len(result["downgraded_paths"]):
            issue("DOWNGRADE_STATS_UNCONFIRMED", "record.stats.downgraded")
        docs = {doc.document_id: doc.text for doc in snapshot.documents}
        for evidence in label["evidence"]:
            if evidence["kind"] != "text":
                continue
            text = docs.get(evidence["document_id"])
            start, end = evidence["start"], evidence["end"]
            exact = text is not None and 0 <= start < end <= len(text) and text[start:end] == evidence["quote"]
            result["text_spans"].append({"evidence_id": evidence["id"], "exact_codepoint_slice": exact})
            if not exact:
                issue("INVALID_EVIDENCE_SPAN", evidence["id"], "error")
        # 최소 원문 컨텍스트만 전달한다. IntakeRequest나 실행 원장을 합성하지 않는다.
        checks, issues = validate_evidence(raw, label, SimpleNamespace(snapshot=snapshot))
        result["evidence"] = checks
        result["issues"].extend(issues)
        questions = label["questions"]
        result["questions"] = {
            "scope": "posting",
            "producer_status": questions["status"],
            "item_count": len(questions["items"]),
            "interpretation": (
                "no_questions_in_posting_body"
                if questions["status"] == "complete" and not questions["items"]
                else "posting_body_only"
            ),
            "form_revision": None,
            "needs_form": True,
        }
        issue("FORM_SCOPE_UNCONFIRMED", "questions")
    except InvalidOutput as exc:
        issue("INVALID_OUTPUT", exc.path, "error")
    except (ValueError, TypeError, KeyError, RecursionError, OverflowError):
        issue("INVALID_INPUT_OR_OUTPUT", "record", "error")
    if any(i["severity"] == "error" for i in result["issues"]):
        result["outcome"] = "failed"
    return result


def review_unbound_bundle(bundle, *, allow_synthetic=False):
    """정상 형식이어도 needs_review. 실행/모델의 의미 정확도·저장 적합성은 판정하지 않는다."""
    if not isinstance(bundle.manifest, UnboundManifest):
        raise BundleError("UNBOUND_PROFILE_REQUIRED", "manifest.binding")
    if bundle.manifest.data_kind == "synthetic" and not allow_synthetic:
        raise BundleError("SYNTHETIC_NOT_ALLOWED", "manifest.data_kind")
    rows = [_inspect(sample, bundle.manifest.artifact) for sample in bundle.samples]
    return {
        "report_version": "posting-handoff-review.v1",
        "mode": "unbound_cpu_review",
        "bundle_id": bundle.manifest.bundle_id,
        "run_id": None,
        "manifest_sha256": bundle.manifest_sha256,
        "registry_sha256": None,
        "needs_attention": True,
        "counts": dict(Counter(row["outcome"] for row in rows)),
        "rows": rows,
        "issues": copy.deepcopy(bundle.issues),
        "publication_allowed": False,
        "training_allowed": False,
        "persisted_to_service": False,
    }
