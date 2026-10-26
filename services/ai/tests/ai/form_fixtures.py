"""전부 직접 만든 합성 자료. 실제 공고·개인 폼·모델 출력이 아니다."""

from datetime import datetime

from app.ai.form_contract import form_sha256
from app.ai.intake_contract import text_sha256

NOW = datetime.fromisoformat("2026-10-23T06:00:00+00:00")
TEXT = "😀 합성 지원서\n지원 동기를 쓰세요. 필수, 공백 포함 0~500자.\n첨부는 PDF 1MB.\n동의는 직접 선택."


def rule(value=True):
    return {"state": "known", "value": value, "evidence_refs": ["ev-1"]}


def field(ref="essay-1", kind="essay"):
    return {
        "field_ref": ref,
        "kind": kind,
        "label": "지원 동기" if kind == "essay" else "합성 필드",
        "evidence_refs": ["ev-1"],
        "applies": rule(),
        "required": rule(),
        "length": {
            "state": "specified",
            "min_length": 0,
            "max_length": 500,
            "unit": "characters",
            "count_spaces": True,
            "encoding": None,
            "counting_rule": "Unicode code point 수",
            "evidence_refs": ["ev-1"],
        }
        if kind == "essay"
        else None,
        "attachment": {"state": "known", "extensions": ["pdf"], "max_bytes": 1_000_000, "evidence_refs": ["ev-1"]}
        if kind == "attachment"
        else None,
    }


def seal(request, context):
    snap = request["snapshot"]
    snap["content_sha256"] = form_sha256(snap)
    context.update(current_form_revision=snap["form_revision"], current_form_sha256=snap["content_sha256"])


def case():
    quote = "지원 동기를 쓰세요. 필수, 공백 포함 0~500자."
    start = TEXT.index(quote)
    app = {
        "application_ref": "synthetic-application",
        "owner_id": "synthetic-user",
        "posting_ref": "synthetic-posting",
        "position_ref": "synthetic-position",
        "branch_ref": "new-graduate",
    }
    request = {
        "contract_version": "form-preflight.v1",
        "application": app,
        "snapshot": {
            "form_revision": "form-v1",
            "content_sha256": "0" * 64,
            "posting_ref": app["posting_ref"],
            "position_ref": app["position_ref"],
            "branch_ref": app["branch_ref"],
            "scope": "application_form",
            "visibility": "private",
            "owner_id": app["owner_id"],
            "observed_at": "2026-10-23T14:00:00+09:00",
            "access": "readable",
            "completeness": "complete",
            "unread_reasons": [],
            "documents": [{"document_id": "form-text", "text": TEXT, "sha256": text_sha256(TEXT)}],
            "evidence": [
                {
                    "evidence_ref": "ev-1",
                    "document_id": "form-text",
                    "start": start,
                    "end": start + len(quote),
                    "quote": quote,
                }
            ],
            "fields": [field()],
        },
        "draft_bindings": [],
    }
    context = {
        "principal_id": app["owner_id"],
        "application_ref": app["application_ref"],
        "posting_ref": app["posting_ref"],
        "position_ref": app["position_ref"],
        "branch_ref": app["branch_ref"],
        "current_form_revision": None,
        "current_form_sha256": None,
        "observation_accepted": True,
        "coverage_verified": True,
        "verified_evidence_refs": ["ev-1"],
        "verified_field_refs": ["essay-1"],
    }
    seal(request, context)
    return request, context


def binding(request, ref="draft-1", field_ref="essay-1"):
    snap = request["snapshot"]
    return {
        "draft_ref": ref,
        "form_revision": snap["form_revision"],
        "form_sha256": snap["content_sha256"],
        "field_ref": field_ref,
    }
