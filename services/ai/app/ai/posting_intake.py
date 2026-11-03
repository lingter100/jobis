"""v3 오프라인 결과의 CPU 소비 어댑터. 순수 변환이며 모델 호출·파일·DB·HTTP 부작용이 없다."""

import copy
import json
from datetime import UTC, datetime

from pydantic import ValidationError

from collector.condition_audit import AUDITED_PROMPTS
from collector.condition_audit import audit as audit_conditions

from .intake_contract import (
    IntakeRequest,
    Receipt,
    aware_time,
    canonical_sha256,
    input_sha256,
    snapshot_sha256,
    text_sha256,
)
from .text_grounding import validate_evidence
from .v3_payload import InvalidOutput, iter_facts, parse_raw_json, validate_label, validate_sampling
from .v3_projection import project_fields

ADAPTER_VERSION = "posting-intake.v1"
MAX_RECORD_BYTES = 2_000_000
MAX_REQUEST_BYTES = 2_000_000


def adapt_v3(record: dict, request: dict, receipt: dict | None = None, *, now: datetime | None = None) -> dict:
    """receipt는 별도 실행 기록이다. 반환 audit는 내부 검수용이며 공개 API에 노출하지 않는다."""
    result = {
        "contract_version": "collection.v1",
        "adapter_version": ADAPTER_VERSION,
        "request_id": None,
        "task": "collection.extract.v1",
        "outcome": "failed",
        "payload": None,
        "evidence": [],
        "issues": [],
        "candidate_valid": False,
        "publication_allowed": False,
        "draft_ready": False,
        "audit": {},
    }

    def issue(code, path, severity="review"):
        result["issues"].append({"code": code, "path": path, "severity": severity})

    try:
        if len(json.dumps(request, ensure_ascii=False, allow_nan=False).encode("utf-8")) > MAX_REQUEST_BYTES:
            issue("INVALID_INPUT", "request.size", "error")
            return result
        req = IntakeRequest.model_validate(request)
        result.update(
            request_id=req.request_id,
            snapshot_id=req.snapshot.snapshot_id,
            input_content_sha256=req.snapshot.content_sha256,
            artifact_ref=req.expected_artifact.model_dump(),
        )
        moment = now or datetime.now(UTC)
        if moment.tzinfo is None or moment.utcoffset() is None:
            raise ValueError("now에는 시간대가 필요하다")
        if req.state != "active" or (req.deadline_at is not None and aware_time(req.deadline_at) <= moment):
            result["outcome"] = "cancelled"
            issue("CANCELLED" if req.state == "cancelled" else "REQUEST_EXPIRED", "request.state", "error")
            return result
        # 복제 전에 크기·JSON 타입을 검사한다. 원문이 포함된 검증 예외를 로그로 내보내지 않는다.
        encoded = json.dumps(record, ensure_ascii=False, allow_nan=False)
        if len(encoded.encode("utf-8")) > MAX_RECORD_BYTES:
            raise InvalidOutput("record.size")
        if receipt is not None and len(json.dumps(receipt, allow_nan=False).encode("utf-8")) > 16_384:
            raise InvalidOutput("receipt.size")
        result["audit"] = {
            "record": copy.deepcopy(record),
            "record_sha256": canonical_sha256(record),
            "receipt": copy.deepcopy(receipt),
        }
        if (
            req.current_snapshot_id != req.snapshot.snapshot_id
            or req.current_content_sha256 != req.snapshot.content_sha256
        ):
            issue("STALE_SNAPSHOT", "request.current_snapshot_id", "error")
            return result
        snap = req.snapshot.model_dump()
        if snapshot_sha256(snap) != req.snapshot.content_sha256 or any(
            text_sha256(d.text) != d.sha256 for d in req.snapshot.documents
        ):
            issue("INPUT_HASH_MISMATCH", "request.snapshot", "error")
            return result
        if (
            not isinstance(record, dict)
            or type(record.get("id")) not in (str, int)
            or str(record["id"]) != req.posting_ref
        ):
            raise InvalidOutput("record.id")
        if record.get("status") != "ok" or record.get("error") is not None:
            issue("PRODUCER_FAILED", "record.status", "error")
            return result
        if record.get("finish_reason") != "stop":
            issue("OUTPUT_TRUNCATED", "record.finish_reason", "error")
            return result
        if not isinstance(record.get("raw"), str):
            raise InvalidOutput("record.raw")
        validate_sampling(record.get("sampling"))
        raw = parse_raw_json(record["raw"])
        label = record.get("label")
        validate_label(raw, raw=True)
        validate_label(label)
        if record.get("prompt_version") in AUDITED_PROMPTS:
            for path in audit_conditions(label, "\n".join(d.text for d in req.snapshot.documents)):
                issue("SEMANTIC_VALIDATION_FAILED", path, "error")
        if raw["schema_version"] != label["schema_version"] or label["schema_version"] != req.expected_artifact.schema_version:
            raise InvalidOutput("schema_version.artifact_mismatch")
        if (
            record.get("model") != req.expected_artifact.model_id
            or record.get("prompt_version") != req.expected_artifact.prompt_version
        ):
            issue("ARTIFACT_MISMATCH", "record.model/prompt_version", "error")
        if receipt is None or any(v is None for v in req.expected_artifact.model_dump().values()):
            issue("PROVENANCE_INCOMPLETE", "receipt")
        else:
            proof = Receipt.model_validate(receipt)
            if (
                proof.request_id != req.request_id
                or proof.artifact != req.expected_artifact
                or proof.input_sha256 != input_sha256(req)
                or proof.raw_sha256 != text_sha256(record["raw"])
                or proof.label_sha256 != canonical_sha256(label)
                or canonical_sha256(record.get("sampling")) != proof.artifact.config_sha256
            ):
                issue("PROVENANCE_MISMATCH", "receipt", "error")
        raw_facts = list(iter_facts(raw))
        facts = list(iter_facts(label))
        if len(raw_facts) != len(facts):
            raise InvalidOutput("label.postprocess_shape")
        for (path, fact, _, _), (raw_path, original, _, _) in zip(facts, raw_facts, strict=True):
            if path != raw_path or not set(fact["evidence_ids"]) <= set(original["evidence_ids"]):
                raise InvalidOutput(path + ".postprocess")
            if fact != original:
                # 생산자가 근거를 제거한 변경도 보존하고 서비스 검수 대상으로 남긴다.
                unchanged = fact["value"] == original["value"] and fact["state"] == original["state"]
                downgraded = original["state"] == "known" and fact["state"] == "unknown" and fact["value"] is None
                if not (unchanged or downgraded):
                    raise InvalidOutput(path + ".postprocess")
                issue("POSTPROCESS_DOWNGRADED", path)
            if fact["state"] == "not_stated" and req.snapshot.completeness != "complete":
                issue("INPUT_INCOMPLETE", path)
            if fact["state"] == "conflicting":
                issue("SEMANTIC_CONFLICT", path)
        if raw["questions"]["status"] != label["questions"]["status"] or raw["issues"] != label["issues"]:
            raise InvalidOutput("label.postprocess_metadata")
        for key in ("start", "end"):
            if raw[key]["precision"] != label[key]["precision"]:
                raise InvalidOutput(key + ".precision")
        checks, evidence_issues = validate_evidence(raw, label, req)
        result["evidence"].extend(checks)
        result["issues"].extend(evidence_issues)
        if not label["jobs"]:
            issue("EMPTY_JOBS", "jobs")
        for i, job in enumerate(label["jobs"]):
            if job["name"]["state"] != "known":
                issue("JOB_IDENTITY_UNKNOWN", f"jobs[{i}].name")
        for key in ("title", "company_name"):
            if label[key]["state"] != "known":
                issue("POSTING_IDENTITY_UNKNOWN", key)
        if label["issues"]:
            issue("PRODUCER_REVIEW_REQUIRED", "label.issues")
        if req.snapshot.completeness != "complete":
            issue("INPUT_INCOMPLETE", "snapshot.completeness")
        url = label["application_url"]
        if url["state"] == "known":
            matches = [
                link
                for link in req.snapshot.links
                if link.allowed and link.purpose == "application" and link.href == url["value"]
            ]
            if len(matches) != 1:
                issue("UNOBSERVED_APPLICATION_LINK", "application_url")
        if "questions" in req.requested_fields:
            issue(
                "FORM_SCOPE_UNCONFIRMED" if req.snapshot.scope == "posting" else "FORM_CONSTRAINTS_UNCONFIRMED",
                "questions",
            )
        orders = [q["order"]["value"] for q in label["questions"]["items"] if q["order"]["state"] == "known"]
        if len(orders) != len(set(orders)) or any(order < 1 for order in orders):
            issue("QUESTION_ORDER_UNCONFIRMED", "questions.items")
        if any(
            q["max_length"]["state"] == "known" and q["max_length"]["value"] == 0 for q in label["questions"]["items"]
        ):
            issue("QUESTION_LIMIT_UNCONFIRMED", "questions.items")
        candidate = project_fields(label, req)
        result["audit"]["normalized_candidate"] = candidate
        result["audit"]["producer_metrics"] = {
            key: record.get(key) for key in ("sec_per_item", "prompt_tokens", "output_tokens")
        }
        result["idempotency_key"] = canonical_sha256(
            {
                "adapter": ADAPTER_VERSION,
                "input": input_sha256(req),
                "artifact": req.expected_artifact.model_dump(),
                "fields": sorted(req.requested_fields),
            }
        )
        if any(i["severity"] == "error" for i in result["issues"]):
            result["outcome"] = "failed"
        elif result["issues"]:
            result["outcome"] = "needs_review"
        else:
            result.update(outcome="ok", payload=candidate, candidate_valid=True)
        return result
    except ValidationError as exc:
        issue("INVALID_INPUT", ".".join(str(p) for p in exc.errors(include_input=False)[0]["loc"]), "error")
    except InvalidOutput as exc:
        issue("INVALID_OUTPUT", exc.path, "error")
    except (ValueError, TypeError, RecursionError, KeyError, OverflowError):
        issue("INVALID_INPUT_OR_OUTPUT", "input", "error")
    return result
