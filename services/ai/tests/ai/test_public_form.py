"""실제 원문/개인 답변 없이 작성한 플랫폼 합성 회귀."""

import os

import httpx
import pytest

from app.ai.greenhouse_form import ObservationError
from app.ai.public_form import target
from app.ai.toss_form import READ_FORM, allowed_request, observe, parse_form

URL = "https://toss.im/career/apply/basic/123"
NOW = "2026-10-27T03:00:00+00:00"


def metadata():
    return {
        "hasEmail": True,
        "hasSubmit": True,
        "textareaCount": 1,
        "rows": [
            {
                "label": "문제 해결 경험 😀\n구체적으로 설명",
                "description": "공백 포함 500자 이내",
                "required": True,
                "name": "fields.question_1",
                "type": "textarea",
                "maxlength": 500,
                "choices": [],
                "value": "비공개 작성 답변",
            },
            {
                "label": "포트폴리오",
                "description": "PDF 첨부",
                "required": False,
                "name": "fields.cover_letter",
                "type": "input_file",
                "maxlength": None,
                "choices": [],
            },
        ],
    }


def test_notice_and_application_share_canonical_source_without_guessing_position_id():
    assert target("https://toss.im/career/job-detail?job_id=123") == target(URL)
    assert target(URL) == ("toss", "toss:123", URL)
    assert target("https://job-boards.greenhouse.io/example/jobs/123")[1] == "greenhouse:example:123"


@pytest.mark.parametrize(
    "url",
    [
        URL + "?token=secret",
        URL + "#apply",
        URL + "/",
        URL.replace("123", "0"),
        URL.replace("toss.im", "toss.im.evil.test"),
        URL.replace("https:", "http:"),
        URL.replace("toss.im", "user@toss.im"),
        URL.replace("toss.im", "toss.im:443"),
        "https://toss.im/career/job-detail?job_id=123&job_id=456",
        "https://toss.im/career/job-detail?job_id=%31",
        "https://toss.im/career/apply/prospect/123",
        "https://127.0.0.1/",
        "https://toss.im/career/apply/basic/123\n",
    ],
)
def test_only_exact_public_targets_are_accepted(url):
    with pytest.raises(ValueError):
        target(url)


def test_question_evidence_requirement_limit_and_attachment_are_preserved():
    a = parse_form(URL, metadata(), observed_at=NOW)
    b = parse_form(URL, metadata(), observed_at="2026-10-27T04:00:00+00:00")
    assert a.form_revision == b.form_revision and a.observation_sha256 != b.observation_sha256
    assert a.questions[0].required and a.questions[0].controls[0].html_maxlength == 500
    assert a.questions[1].kind == "attachment_or_text" and not a.questions[1].required
    assert a.questions[0].description == "공백 포함 500자 이내"
    doc = next(d for d in a.documents if d.document_id == "question-labels")
    for q in a.questions:
        assert doc.text[q.start : q.end] == q.label == q.quote
    assert "비공개 작성 답변" not in a.model_dump_json()
    assert not a.no_questions_confirmed and not a.drafting_authorized
    assert a.coverage == "initial_public_form_only"


def test_zero_long_text_is_not_complete_or_no_questions():
    data = metadata()
    data["rows"] = data["rows"][1:]
    data["textareaCount"] = 0
    result = parse_form(URL, data, observed_at=NOW)
    assert not result.no_questions_confirmed
    assert result.questions[0].kind == "attachment_or_text"


@pytest.mark.parametrize(
    "change",
    [
        {"hasEmail": False},
        {"hasSubmit": False},
        {"rows": []},
        {"textareaCount": 2},
    ],
)
def test_missing_form_or_unparsed_visible_textarea_fails_closed(change):
    with pytest.raises(ObservationError):
        parse_form(URL, {**metadata(), **change}, observed_at=NOW)


def test_browser_network_allows_only_read_only_required_public_resources():
    assert allowed_request(URL, "GET", "document", "123")
    assert allowed_request("https://api-public.toss.im/api/v3/ipd-eggnog/career/jobs/123", "GET", "fetch", "123")
    assert allowed_request("https://static.toss.im/frontend/app.js", "GET", "script", "123")
    for url, method, resource in [
        (URL, "POST", "document"),
        (URL.replace("123", "456"), "GET", "document"),
        ("https://toss.im/auth", "GET", "document"),
        ("https://static.toss.im/evil", "GET", "document"),
        ("https://api-public.toss.im/private", "GET", "fetch"),
        ("http://169.254.169.254/latest/meta-data", "GET", "fetch"),
        ("https://toss.im.evil.test/", "GET", "script"),
        ("https://toss.im/career/apply/basic/123?redirect=private", "GET", "document"),
    ]:
        assert not allowed_request(url, method, resource, "123")


def test_robots_denial_never_launches_browser():
    calls = []

    def handler(request):
        calls.append(request.url.path)
        return httpx.Response(200, text="User-agent: *\nDisallow: /career/apply/")

    def forbidden():
        pytest.fail("robots 거부 뒤 브라우저 실행 금지")

    with (
        httpx.Client(transport=httpx.MockTransport(handler)) as client,
        pytest.raises(ObservationError, match="ROBOTS_DISALLOWED"),
    ):
        observe(URL, client=client, browser_factory=forbidden)
    assert calls == ["/robots.txt"]


@pytest.mark.skipif(os.environ.get("FORM_DOM_BROWSER_TEST") != "1", reason="별도 Chromium DOM 회귀")
def test_real_dom_reader_preserves_essay_and_ignores_answers_or_external_text():
    from playwright.sync_api import sync_playwright

    # 직접 작성한 합성 TDS 양식. 실제 사이트 원문·지원자 자료를 복사하지 않았다.
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            page = browser.new_page()
            page.set_content('''<p>본문에만 있는 가짜 문항</p><form>
              <div><div style="--pc-form-field-template-columns:auto">
                <label data-tds-desktop-label-required-state>문제 해결 경험 😀</label>
                <textarea name="essay" maxlength="500">비공개 답변</textarea>
              </div><p>공백 포함 500자 이내</p></div>
              <div style="--pc-form-field-template-columns:auto"><label>이메일</label>
                <input name="fields.email" value="private@example.test"></div>
              <div style="--pc-form-field-template-columns:auto"><label>포트폴리오</label>
                <input type="file" name="portfolio"></div>
              <button type="submit">제출하기</button></form>''')
            observation = parse_form(URL, page.evaluate(READ_FORM), observed_at=NOW)
            assert len(observation.questions) == 3
            q = observation.questions[0]
            assert q.kind == "long_text" and q.required and q.controls[0].html_maxlength == 500
            assert q.description == "공백 포함 500자 이내"
            for private in ("비공개 답변", "private@example", "가짜 문항"):
                assert private not in observation.model_dump_json()
            page.evaluate("document.querySelector('form').insertAdjacentHTML('beforeend','<textarea>unlabelled</textarea>')")
            with pytest.raises(ObservationError, match="UNSUPPORTED_CONTROL_SCHEMA"):
                parse_form(URL, page.evaluate(READ_FORM), observed_at=NOW)
        finally:
            browser.close()
