"""인계 결과를 별도 요청 목록과 대조한다. 저장·게시·영구 중복 억제는 수행하지 않는다."""

import copy
from collections import Counter, defaultdict
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import Field, model_validator

from .handoff_bundle import BundleError, LoadedBundle, UnboundManifest
from .intake_contract import IntakeRequest, Strict, canonical_sha256
from .posting_intake import adapt_v3


class RequestRegistry(Strict):
    registry_version: Literal["posting-requests.v1"]
    requests: Annotated[list[IntakeRequest], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def unique_requests(self):
        ids = [request.request_id for request in self.requests]
        if len(ids) != len(set(ids)):
            raise ValueError("원장 요청 ID 중복")
        return self


def _block(result, code, path, *, failed=False):
    result["issues"].append({"code": code, "path": path, "severity": "error" if failed else "review"})
    result.update(outcome="failed" if failed else "needs_review", payload=None, candidate_valid=False)


def review_bundle(bundle: LoadedBundle, registry: RequestRegistry, *, allow_synthetic=False, now=None) -> dict:
    """진행 상태는 bundle의 자기 신고가 아니라 신뢰한 호출자의 registry에서 얻는다."""
    if isinstance(bundle.manifest, UnboundManifest):
        raise BundleError("UNBOUND_REVIEW_REQUIRED", "manifest.binding")
    if bundle.manifest.data_kind == "synthetic" and not allow_synthetic:
        raise BundleError("SYNTHETIC_NOT_ALLOWED", "manifest.data_kind")
    moment = now or datetime.now(UTC)
    if moment.tzinfo is None or moment.utcoffset() is None:
        raise BundleError("INVALID_CLOCK", "now")
    requests = {request.request_id: request for request in registry.requests}
    rows, candidates = [], defaultdict(list)
    for sample in bundle.samples:
        request = requests.get(sample.request_id)
        if request is None:
            rows.append(
                {
                    "request_id": sample.request_id,
                    "disposition": "failed",
                    "result": None,
                    "issues": [{"code": "REQUEST_NOT_REGISTERED", "path": "request_id", "severity": "error"}],
                }
            )
            continue
        result = adapt_v3(sample.record, request.model_dump(), sample.receipt, now=moment)
        # 취소된 요청은 receipt·모델 결과로 다시 활성화하지 않는다.
        if result["outcome"] != "cancelled":
            if sample.snapshot != request.snapshot.model_dump():
                _block(result, "DISPATCH_SNAPSHOT_MISMATCH", "snapshot", failed=True)
            if bundle.manifest.artifact != request.expected_artifact:
                _block(result, "EXPECTED_ARTIFACT_MISMATCH", "artifact", failed=True)
            if sample.receipt is not None and sample.receipt.get("run_id") != bundle.manifest.run_id:
                _block(result, "RUN_ID_MISMATCH", "receipt.run_id", failed=True)
            for issue in bundle.issues:
                result["issues"].append(copy.deepcopy(issue))
            if bundle.issues and result["outcome"] == "ok":
                result.update(outcome="needs_review", payload=None, candidate_valid=False)
        row = {
            "request_id": sample.request_id,
            "disposition": "candidate" if result["candidate_valid"] else result["outcome"],
            "result": result,
            "issues": [],
        }
        rows.append(row)
        if result["candidate_valid"]:
            candidates[result["idempotency_key"]].append(row)
    for group in candidates.values():
        if len(group) == 1:
            continue
        # 사용량/시각 차이는 제외하고 실제 raw+label 내용이 같은 재전송만 중복으로 본다.
        outputs = {
            canonical_sha256({key: row["result"]["audit"]["record"][key] for key in ("raw", "label")}) for row in group
        }
        if len(outputs) != 1:
            for row in group:
                _block(row["result"], "CONFLICTING_RETRY_RESULT", "idempotency_key")
                row["disposition"] = "conflict"
        else:
            for row in group[1:]:
                _block(row["result"], "DUPLICATE_RESULT", "idempotency_key")
                row.update(disposition="duplicate", duplicate_of=group[0]["request_id"])
    received = {sample.request_id for sample in bundle.samples}
    missing = sorted(set(requests) - received)
    counts = dict(Counter(row["disposition"] for row in rows))
    attention = bool(
        missing or bundle.issues or any(row["disposition"] not in {"candidate", "duplicate"} for row in rows)
    )
    return {
        "report_version": "posting-handoff-review.v1",
        "mode": "offline_cpu_review",
        "bundle_id": bundle.manifest.bundle_id,
        "run_id": bundle.manifest.run_id,
        "manifest_sha256": bundle.manifest_sha256,
        "registry_sha256": canonical_sha256(registry.model_dump()),
        "checked_at": moment.isoformat(),
        "data_kind_declared": bundle.manifest.data_kind,
        "needs_attention": attention,
        "counts": counts,
        "missing_request_ids": missing,
        "rows": rows,
        "issues": copy.deepcopy(bundle.issues),
        "publication_allowed": False,
        "training_allowed": False,
        "persisted_to_service": False,
    }
