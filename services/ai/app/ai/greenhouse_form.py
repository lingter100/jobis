"""공식 공개 양식 API와 실제 application-form의 메타데이터만 읽는다."""

import json
import re
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx
from bs4 import BeautifulSoup

from .form_observation import FormObservation, seal_observation
from .intake_contract import canonical_sha256, text_sha256

API_ORIGIN = "https://boards-api.greenhouse.io"
PAGE_ORIGIN = "https://job-boards.greenhouse.io"
MAX_BYTES = 2_000_000
USER_AGENT = "JobCoverageResearch/1.0"
SUPPORTED_TYPES = {
    "input_text",
    "input_hidden",
    "input_file",
    "textarea",
    "multi_value_single_select",
    "multi_value_multi_select",
}


class ObservationError(Exception):
    """원문·서버 오류 본문 대신 고정 코드만 외부로 반환한다."""


def target(url: str) -> tuple[str, str]:
    parsed = urlsplit(url)
    match = re.fullmatch(r"/([a-zA-Z0-9_-]{1,80})/jobs/([1-9][0-9]{0,19})", parsed.path)
    if (
        parsed.scheme != "https"
        or parsed.netloc != "job-boards.greenhouse.io"
        or parsed.query
        or parsed.fragment
        or not match
    ):
        raise ValueError("지원 URL은 Greenhouse 공개 양식의 정규 주소여야 한다")
    return match.group(1), match.group(2)


def _get(client: httpx.Client, url: str) -> tuple[int, str]:
    # 고정 두 호스트만 호출하고 리다이렉트·쿠키·환경 프록시·인증은 사용하지 않는다.
    try:
        with client.stream("GET", url, follow_redirects=False) as response:
            chunks, size = [], 0
            for chunk in response.iter_bytes():
                size += len(chunk)
                if size > MAX_BYTES:
                    raise ObservationError("RESPONSE_TOO_LARGE")
                chunks.append(chunk)
            return response.status_code, b"".join(chunks).decode("utf-8", errors="strict")
    except (httpx.HTTPError, UnicodeError) as exc:
        raise ObservationError("SOURCE_UNAVAILABLE") from exc


def _robots_allowed(client: httpx.Client, origin: str, paths: list[str]) -> bool:
    # 이미 검증된 수집기 파서를 읽기 전용 재사용한다. 전역 HTTP/DB 함수는 호출하지 않는다.
    from collector.net import parse_robots, rules_allow

    status, body = _get(client, origin + "/robots.txt")
    if status in {404, 410}:
        return True
    if status != 200:
        return False
    rules = parse_robots(body)
    return all(rules_allow(rules, path) for path in paths)


def _text(html: str | None) -> str:
    return BeautifulSoup(html or "", "html.parser").get_text(" ", strip=True)


def _normalized(label: str) -> str:
    return " ".join(label.split()).rstrip(" *")


def _page_controls(html: str) -> list[dict] | None:
    form = BeautifulSoup(html, "html.parser").find("form", id="application-form")
    if form is None:
        return None
    result = []
    for element in form.select("input[id], textarea[id], select[id]"):
        if any(
            node.has_attr("hidden")
            or node.get("aria-hidden") == "true"
            or re.search(r"(?:display\s*:\s*none|visibility\s*:\s*hidden)", node.get("style", ""), re.IGNORECASE)
            for node in (element, *element.parents)
            if getattr(node, "attrs", None) is not None
        ):
            continue
        name = element.get("id")
        if not name or name.startswith(("g-recaptcha", "iti-")):
            continue
        label = form.find("label", attrs={"for": name})
        fieldset = element.find_parent("fieldset")
        legend = fieldset.find("legend") if fieldset else None
        # 첨부의 Attach 표시만으로 질문명이 일치했다고 판단하지 않는다.
        display = legend or label
        raw_max = element.get("maxlength")
        maxlength = int(raw_max) if raw_max and re.fullmatch(r"[0-9]{1,7}", raw_max) else None
        displayed_label = display.get_text(" ", strip=True) if display else ""
        result.append(
            {
                "name": name,
                "tag": element.name,
                "type": element.get("type", ""),
                "label": displayed_label,
                "required": (displayed_label.rstrip().endswith("*") or element.has_attr("required"))
                if display
                else None,
                "maxlength": maxlength if maxlength is not None and maxlength <= 1_000_000 else None,
            }
        )
    return result


def _match(control: dict, label: str, page: dict[str, dict], alternative: bool) -> tuple[str, int | None]:
    if control["type"] == "input_hidden":
        return "hidden", None
    actual = page.get(control["name"])
    if actual is None:
        return ("alternative_not_opened" if alternative else "missing"), None
    expected_type = control["type"]
    correct_type = (
        (expected_type == "textarea" and actual["tag"] == "textarea")
        or (expected_type == "input_file" and actual["type"] == "file")
        or (expected_type == "input_text" and actual["tag"] == "input" and actual["type"] in {"text", "tel", "email"})
        or (expected_type.startswith("multi_value_") and actual["tag"] in {"input", "select"})
    )
    same_label = _normalized(actual["label"]) == _normalized(label)
    return ("matched" if correct_type and same_label else "mismatch"), actual["maxlength"]


def parse_form(url: str, payload: dict, html: str, *, observed_at: str) -> FormObservation:
    board, job = target(url)
    if type(payload.get("id")) is not int or str(payload["id"]) != job or payload.get("absolute_url") != url:
        raise ObservationError("SOURCE_TARGET_MISMATCH")
    # questions가 빠진 응답을 빈 지원 양식으로 취급하지 않는다.
    if not isinstance(payload.get("questions"), list):
        raise ObservationError("APPLICATION_QUESTIONS_MISSING")
    controls = _page_controls(html)
    if controls is None:
        raise ObservationError("APPLICATION_FORM_NOT_FOUND")
    page = {c["name"]: c for c in controls}
    if len(page) != len(controls):
        raise ObservationError("DUPLICATE_PAGE_CONTROL")
    documents, questions = [], []
    # 본문(content)·지원자 값·스크립트·쿠키를 저장하지 않는다.
    projected = {
        key: payload.get(key)
        for key in (
            "questions",
            "location_questions",
            "compliance",
            "demographic_questions",
            "data_compliance",
        )
    }
    api_text = json.dumps(projected, ensure_ascii=False, sort_keys=True, indent=2)
    page_text = json.dumps(controls, ensure_ascii=False, sort_keys=True, indent=2)
    for document_id, text in (("application-api", api_text), ("application-page", page_text)):
        if len(text) > 200_000:
            raise ObservationError("FORM_TOO_LARGE")
        documents.append({"document_id": document_id, "text": text, "sha256": text_sha256(text)})
    # JSON 이스케이프에 오프셋을 매기지 않고 별도 문항 문서에 인용을 결합한다.
    labels = []
    for category in ("questions", "location_questions", "compliance"):
        rows = payload.get(category)
        rows = [] if rows is None else rows
        if not isinstance(rows, list):
            raise ObservationError("UNSUPPORTED_QUESTION_SCHEMA")
        for row in rows:
            if (
                not isinstance(row, dict)
                or not isinstance(row.get("label"), str)
                or type(row.get("required")) is not bool
                or not isinstance(row.get("fields"), list)
                or not row["fields"]
            ):
                raise ObservationError("UNSUPPORTED_QUESTION_SCHEMA")
            fields = row["fields"]
            converted = []
            for field in fields:
                if (
                    not isinstance(field, dict)
                    or field.get("type") not in SUPPORTED_TYPES
                    or not isinstance(field.get("name"), str)
                    or not field["name"]
                ):
                    raise ObservationError("UNSUPPORTED_CONTROL_SCHEMA")
                match, maxlength = _match(field, row["label"], page, len(fields) > 1)
                page_required = page.get(field["name"], {}).get("required")
                if match == "matched" and page_required != row["required"]:
                    match = "mismatch"
                converted.append(
                    {
                        "name": field["name"],
                        "type": field["type"],
                        "choices": field.get("values", []),
                        "page_match": match,
                        "html_maxlength": maxlength,
                        "page_required": page_required,
                    }
                )
            types = {field["type"] for field in fields}
            kind = (
                "attachment_or_text"
                if "input_file" in types
                else "long_text"
                if types == {"textarea"}
                else "short_text"
                if types == {"input_text"}
                else "hidden"
                if types == {"input_hidden"}
                else "choice"
                if all(t.startswith("multi_value_") for t in types)
                else "other"
            )
            start = sum(len(label) + 1 for label in labels)
            labels.append(row["label"])
            questions.append(
                {
                    "question_ref": "gh-"
                    + canonical_sha256({"category": category, "names": [f["name"] for f in fields]})[:24],
                    "label": row["label"],
                    "description": _text(row.get("description")),
                    "required": row["required"],
                    "category": category,
                    "controls": converted,
                    "answer_rule": "at_least_one" if len(fields) > 1 else "single",
                    "kind": kind,
                    "evidence_document": "question-labels",
                    "start": start,
                    "end": start + len(row["label"]),
                    "quote": row["label"],
                }
            )
    text = "\n".join(labels)
    documents.append({"document_id": "question-labels", "text": text, "sha256": text_sha256(text)})
    unread = ["CONDITIONAL_FIELDS_NOT_EXERCISED", "CLIENT_VALIDATION_NOT_EXECUTED"]
    if any(c["page_match"] != "matched" for q in questions for c in q["controls"]):
        unread.append("SOME_CONTROLS_NOT_CONFIRMED_ON_PAGE")
    if payload.get("demographic_questions") or payload.get("data_compliance"):
        unread.append("CONSENT_AND_DEMOGRAPHICS_REQUIRE_SEPARATE_REVIEW")
    if any(q["kind"] == "attachment_or_text" for q in questions):
        unread.append("ATTACHMENT_ALTERNATIVES_NOT_EXPANDED")
    return seal_observation(
        {
            "contract_version": "application-form-observation.v1",
            "platform": "greenhouse",
            "source_key": f"greenhouse:{board}:{job}",
            "application_url": url,
            "observed_at": observed_at,
            "status": "observed"
            if questions and any(c["page_match"] == "matched" for q in questions for c in q["controls"])
            else "needs_review",
            "scope": "application_form",
            "visibility": "public",
            "coverage": "initial_public_form_only",
            "unread_reasons": unread,
            "documents": documents,
            "questions": questions,
            "central_binding": None,
            "review_approved": False,
            "no_questions_confirmed": False,
            "drafting_authorized": False,
            "submission_authorized": False,
        }
    )


def observe(url: str, *, client: httpx.Client | None = None) -> FormObservation:
    """주입 client는 합성 HTTP 시험용이다. 운영은 매번 인증 없는 새 클라이언트를 쓴다."""
    board, job = target(url)
    if client is None:
        with httpx.Client(timeout=20, trust_env=False, headers={"User-Agent": USER_AGENT}) as fresh:
            return observe(url, client=fresh)
    api_path = f"/v1/boards/{board}/jobs/{job}?questions=true"
    if not (
        _robots_allowed(client, API_ORIGIN, [api_path]) and _robots_allowed(client, PAGE_ORIGIN, [urlsplit(url).path])
    ):
        raise ObservationError("ROBOTS_DISALLOWED_OR_UNAVAILABLE")
    status, raw = _get(client, API_ORIGIN + api_path)
    if status != 200:
        raise ObservationError("SOURCE_AUTH_REQUIRED" if status in {401, 403} else "SOURCE_HTTP_UNAVAILABLE")
    try:
        payload = json.loads(raw)
    except ValueError as exc:
        raise ObservationError("SOURCE_INVALID_JSON") from exc
    status, html = _get(client, url)
    if status != 200:
        raise ObservationError("SOURCE_AUTH_REQUIRED" if status in {401, 403} else "SOURCE_HTTP_UNAVAILABLE")
    if not isinstance(payload, dict):
        raise ObservationError("SOURCE_INVALID_JSON")
    return parse_form(url, payload, html, observed_at=datetime.now(UTC).isoformat())
