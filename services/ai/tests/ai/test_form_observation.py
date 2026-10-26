"""전부 직접 작성한 합성 양식. 실제 지원자 자료나 모델 정답이 아니다."""

import httpx
import pytest
from pydantic import ValidationError

from app.ai.form_observation import FormObservation
from app.ai.greenhouse_form import ObservationError, observe, parse_form, target

URL = "https://job-boards.greenhouse.io/synthetic/jobs/123"
NOW = "2026-10-26T04:00:00+00:00"


def sample():
    return (
        {
            "id": 123,
            "absolute_url": URL,
            "content": "본문의 가짜 문항은 읽지 않는다",
            "questions": [
                {
                    "label": "관심 분야 😀\n설명",
                    "required": True,
                    "description": "<p>두 문장으로 설명</p>",
                    "fields": [{"name": "question_1", "type": "textarea", "values": []}],
                },
                {
                    "label": "이력서",
                    "required": True,
                    "fields": [
                        {"name": "resume", "type": "input_file", "values": []},
                        {"name": "resume_text", "type": "textarea", "values": []},
                    ],
                },
            ],
        },
        """
        <div><label for="body-only">본문 문항</label><textarea id="body-only"></textarea></div>
        <form id="application-form">
        <label for="question_1">관심 분야 😀 설명 *</label>
        <textarea id="question_1" maxlength="1500">개인 답변을 수집하면 안 된다</textarea>
        <fieldset><legend>이력서 *</legend><input type="file" id="resume" value="private.pdf"></fieldset>
        <input type="hidden" value="secret"><script>privateScript()</script></form>""",
    )


def observation():
    api, html = sample()
    return parse_form(URL, api, html, observed_at=NOW)


def test_actual_form_only_preserves_question_limits_alternatives_and_codepoint_evidence():
    result = observation()
    first, attachment = result.questions
    assert first.kind == "long_text" and first.controls[0].page_match == "matched"
    assert first.controls[0].html_maxlength == 1500 and first.required
    assert first.description == "두 문장으로 설명"
    assert attachment.kind == "attachment_or_text" and attachment.answer_rule == "at_least_one"
    assert attachment.controls[1].page_match == "alternative_not_opened"
    doc = next(d for d in result.documents if d.document_id == first.evidence_document)
    assert doc.text[first.start : first.end] == first.label
    assert not any(
        (
            result.drafting_authorized,
            result.submission_authorized,
            result.review_approved,
            result.no_questions_confirmed,
        )
    )
    assert result.central_binding is None and result.coverage == "initial_public_form_only"
    raw = result.model_dump_json()
    for secret in ["가짜 문항", "본문 문항", "개인 답변", "private.pdf", "privateScript", "secret"]:
        assert secret not in raw


def test_unknown_maxlength_is_not_unlimited_and_time_is_not_form_revision():
    api, html = sample()
    html = html.replace(' maxlength="1500"', "")
    a = parse_form(URL, api, html, observed_at=NOW)
    b = parse_form(URL, api, html, observed_at="2026-10-26T05:00:00+00:00")
    assert a.questions[0].controls[0].html_maxlength is None
    assert a.form_revision == b.form_revision and a.observation_sha256 != b.observation_sha256
    api["questions"][0]["label"] += " 변경"
    c = parse_form(URL, api, html, observed_at=NOW)
    assert c.form_revision != a.form_revision and c.questions[0].controls[0].page_match == "mismatch"


@pytest.mark.parametrize("suffix", ["?token=private", "#apply", "/../../x", "%2fapply"])
def test_url_query_fragment_or_path_injection_rejected(suffix):
    with pytest.raises(ValueError):
        target(URL + suffix)


@pytest.mark.parametrize(
    "url",
    [
        "http://job-boards.greenhouse.io/synthetic/jobs/123",
        "https://127.0.0.1/synthetic/jobs/123",
        "https://job-boards.greenhouse.io.evil.test/synthetic/jobs/123",
        "https://user@job-boards.greenhouse.io/synthetic/jobs/123",
    ],
)
def test_source_host_and_scheme_are_fixed(url):
    with pytest.raises(ValueError):
        target(url)


def test_missing_form_or_question_metadata_never_becomes_no_questions():
    api, html = sample()
    with pytest.raises(ObservationError, match="APPLICATION_FORM_NOT_FOUND"):
        parse_form(URL, api, "<p>본문 문항</p>", observed_at=NOW)
    del api["questions"]
    with pytest.raises(ObservationError, match="APPLICATION_QUESTIONS_MISSING"):
        parse_form(URL, api, html, observed_at=NOW)
    api["questions"] = []
    result = parse_form(URL, api, html, observed_at=NOW)
    assert result.status == "needs_review" and not result.no_questions_confirmed


def test_source_target_required_and_type_mismatch_are_detected():
    api, html = sample()
    api["id"] = 124
    with pytest.raises(ObservationError, match="SOURCE_TARGET_MISMATCH"):
        parse_form(URL, api, html, observed_at=NOW)
    api["id"] = 123
    api["questions"][0]["required"] = False
    result = parse_form(URL, api, html, observed_at=NOW)
    assert result.questions[0].controls[0].page_match == "mismatch"
    api["questions"][0]["fields"][0]["type"] = "unknown-widget"
    with pytest.raises(ObservationError, match="UNSUPPORTED_CONTROL_SCHEMA"):
        parse_form(URL, api, html, observed_at=NOW)


def test_hash_tampering_rejected():
    data = observation().model_dump()
    data["questions"][0]["required"] = False
    with pytest.raises(ValidationError):
        FormObservation.model_validate(data)


def test_hidden_control_and_malformed_optional_sections_are_not_confirmed():
    api, html = sample()
    hidden = html.replace('<textarea id="question_1"', '<textarea hidden id="question_1"')
    result = parse_form(URL, api, hidden, observed_at=NOW)
    assert result.questions[0].controls[0].page_match == "missing"
    api["location_questions"] = {}
    with pytest.raises(ObservationError, match="UNSUPPORTED_QUESTION_SCHEMA"):
        parse_form(URL, api, html, observed_at=NOW)


def test_only_get_allowed_public_endpoints_and_robots_checked_first():
    api, html = sample()
    seen = []

    def handler(request):
        seen.append(str(request.url))
        assert request.method == "GET" and "authorization" not in request.headers
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nAllow: /")
        if request.url.host == "boards-api.greenhouse.io":
            assert request.url.params["questions"] == "true"
            return httpx.Response(200, json=api)
        return httpx.Response(200, text=html)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        result = observe(URL, client=client)
    assert len(seen) == 4 and all(u.endswith("robots.txt") for u in seen[:2])
    assert result.questions[0].controls[0].page_match == "matched"


@pytest.mark.parametrize("status,text", [(200, "User-agent: *\nDisallow: /"), (503, "busy"), (403, "forbidden")])
def test_robots_blocks_before_form_fetch(status, text):
    seen = []

    def handler(request):
        seen.append(request.url.path)
        return httpx.Response(status, text=text)

    with (
        httpx.Client(transport=httpx.MockTransport(handler)) as client,
        pytest.raises(ObservationError, match="ROBOTS_DISALLOWED_OR_UNAVAILABLE"),
    ):
        observe(URL, client=client)
    assert seen == ["/robots.txt"]


@pytest.mark.parametrize("status", [302, 401, 404, 429, 500])
def test_source_errors_never_follow_redirect_or_become_empty_success(status):
    def handler(request):
        if request.url.path.endswith("robots.txt"):
            return httpx.Response(200, text="User-agent: *\nAllow: /")
        return httpx.Response(status, headers={"Location": "https://private.test"})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client, pytest.raises(ObservationError):
        observe(URL, client=client)
