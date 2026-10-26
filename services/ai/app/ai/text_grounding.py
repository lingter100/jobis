"""원문 인용의 유일성·Unicode 구간 검사. 이미지나 의미를 판정하지 않는다."""

import re

from .v3_payload import InvalidOutput


def _normalize(text):
    return re.sub(r"\s+", " ", text).strip()


def _index_documents(documents):
    indexed = []
    for doc in documents:
        chars, offsets = [], []
        for i, char in enumerate(doc.text):
            if char.isspace():
                if chars and chars[-1] != " ":
                    chars.append(" ")
                    offsets.append(i)
            else:
                chars.append(char)
                offsets.append(i)
        indexed.append((doc.document_id, "".join(chars), offsets))
    return indexed


def _locations(quote, indexed):
    # 정확히 일치하는 곳이 있어도 공백만 다른 중복까지 센다. 문서 정규화는 요청당 한 번이다.
    target = _normalize(quote)
    found = []
    for document_id, normal, offsets in indexed:
        cursor = normal.find(target)
        while cursor >= 0:
            found.append((document_id, offsets[cursor], offsets[cursor + len(target) - 1] + 1))
            if len(found) == 2:
                return found
            cursor = normal.find(target, cursor + 1)
    return found


def validate_evidence(raw, label, request):
    checks, issues = [], []

    def issue(code, path, severity="review"):
        issues.append({"code": code, "path": path, "severity": severity})

    original_evidence = {e["id"]: e for e in raw["evidence"]}
    documents = {doc.document_id: doc for doc in request.snapshot.documents}
    indexed = _index_documents(request.snapshot.documents)
    for evidence in label["evidence"]:
        original = original_evidence.get(evidence["id"])
        if original is None or _normalize(original["quote"]) != _normalize(evidence["quote"]):
            raise InvalidOutput("evidence.postprocess_quote")
        check = {"evidence_id": evidence["id"], "grounding": "unverified"}
        if evidence["kind"] == "image":
            issue("IMAGE_EVIDENCE_UNVERIFIED", evidence["id"])
            if not request.snapshot.images:
                issue("IMAGE_INPUT_MISSING", evidence["id"], "error")
        elif original["source"] != "text":
            issue("EVIDENCE_KIND_CHANGED", evidence["id"])
        else:
            doc = documents.get(evidence["document_id"])
            start, end = evidence["start"], evidence["end"]
            locations = _locations(original["quote"], indexed)
            if len(locations) > 1:
                issue("AMBIGUOUS_EVIDENCE", evidence["id"])
                check["grounding"] = "ambiguous"
            elif not locations:
                issue("UNSUPPORTED_EVIDENCE", evidence["id"], "error")
                check["grounding"] = "not_found"
            elif (
                not doc
                or not 0 <= start < end <= len(doc.text)
                or doc.text[start:end] != evidence["quote"]
                or locations[0] != (evidence["document_id"], start, end)
            ):
                issue("INVALID_EVIDENCE_SPAN", evidence["id"], "error")
            else:
                check.update(
                    grounding="exact_unique" if original["quote"] == evidence["quote"] else "normalized_unique",
                    document_id=evidence["document_id"],
                    start=start,
                    end=end,
                    quote=evidence["quote"],
                )
        checks.append(check)
    if set(original_evidence) != {e["id"] for e in label["evidence"]}:
        issue("POSTPROCESS_EVIDENCE_REMOVED", "evidence")
    return checks, issues
