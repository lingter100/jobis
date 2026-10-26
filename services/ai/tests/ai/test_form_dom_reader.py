"""별도 명령으로 실행하는 실제 Chromium 회귀. 채용 사이트가 아닌 로컬 합성 로그인 서버다."""

import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import sync_playwright

from app.ai.session_form import bind_session_form
from app.ai.session_form_contract import seal_capture
from tests.ai.session_form_fixtures import NOW, case

pytestmark = pytest.mark.skipif(os.environ.get("FORM_DOM_BROWSER_TEST") != "1",
                                reason="합성 Chromium 회귀는 FORM_DOM_BROWSER_TEST=1로 별도 실행")
READER = (Path(__file__).parents[2] / "app/ai/form_dom_reader.js").read_text(encoding="utf-8")
LOGIN = '''<form id="login" method="post" action="/session"><label>이메일<input name="email"></label>
<label>비밀번호<input name="password" type="password"></label><button>로그인</button></form>'''
FORM = '''<meta charset="utf-8"><form id="application">
<label for="job">직무</label><select id="job" onchange="document.querySelector('#conditional').hidden=this.value!=='design'">
<option value="engineering">개발</option><option value="design">디자인</option></select>
<label for="motivation">😀 지원 동기<textarea hidden>LABEL_PRIVATE_ANSWER</textarea></label>
<textarea id="motivation" required maxlength="500" aria-describedby="limit">PRIVATE_ANSWER</textarea>
<p id="limit">공백 포함 최대 500자</p>
<div id="conditional" hidden><label for="portfolio">디자인 경험</label><textarea id="portfolio"></textarea></div>
<label for="mail">연락처</label><input id="mail" value="PRIVATE_EMAIL">
<input type="hidden" value="PRIVATE_CSRF"><label>비공개<input disabled id="disabled"></label>
<label for="resume">이력서</label><input type="file" id="resume">
<label for="consent">개인정보 동의</label><input type="checkbox" id="consent" checked>
<button type="submit">제출</button></form>'''


@pytest.fixture()
def page():
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def do_GET(self):
            authenticated = "test_session=synthetic" in self.headers.get("Cookie", "")
            body = FORM if self.path == "/apply" and authenticated else LOGIN
            self.send_response(200); self.send_header("Content-Type", "text/html; charset=utf-8"); self.end_headers()
            self.wfile.write(body.encode())

        def do_POST(self):
            self.rfile.read(int(self.headers.get("Content-Length", 0)))
            self.send_response(303); self.send_header("Location", "/apply")
            self.send_header("Set-Cookie", "test_session=synthetic; HttpOnly; SameSite=Strict; Path=/")
            self.end_headers()

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True); thread.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context()
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/apply")
            yield page
            context.close(); browser.close()
    finally:
        server.shutdown(); server.server_close(); thread.join(timeout=3)


def login(page):
    page.locator('input[name="email"]').fill("synthetic@example.test")
    page.locator('input[name="password"]').fill("SYNTHETIC_PASSWORD")
    page.get_by_role("button", name="로그인").click()
    page.wait_for_selector("#application")


def test_login_and_selected_branch_without_secret_or_answer_capture(page):
    denied = page.evaluate(READER, "#login")
    assert "PASSWORD_CONTROL_PRESENT" in denied["unread_reasons"]
    c, b = case(); c["stages"] = [{"stage_ref": "essay", **denied}]
    denied_result = bind_session_form(seal_capture(c).model_dump(), b, principal_id="user-a",
                                      runner_job_ref="synthetic-run", now=NOW)
    assert denied_result["status"] == "needs_auth"
    login(page)
    first = page.evaluate(READER, "#application")
    ids = {f["control_ref"] for f in first["fields"]}
    assert "motivation" in ids and "portfolio" not in ids
    assert "HIDDEN_OR_DISABLED_CONTROL" in first["unread_reasons"]
    assert "UNOBSERVED_BRANCHES_AND_STEPS" in first["unread_reasons"]
    assert first["fields"][1]["label"] == "😀 지원 동기"
    assert first["fields"][1]["html_maxlength"] == 500
    assert "PRIVATE_" not in json.dumps(first) and "SYNTHETIC_PASSWORD" not in json.dumps(first)
    assert "synthetic" not in json.dumps(first)  # 쿠키/계정 입력 불포함
    assert page.locator("#motivation").input_value() == "PRIVATE_ANSWER"
    assert page.locator("#consent").is_checked()
    page.select_option("#job", "design")  # 시험 제어기만 선택. reader는 조작하지 않음
    second = page.evaluate(READER, "#application")
    assert "portfolio" in {f["control_ref"] for f in second["fields"]}
    assert first != second
    c, b = case(); c["stages"] = [{"stage_ref": "essay", **second}]
    c["selections"] = [{"key": "job", "value": "design"}]
    result = bind_session_form(seal_capture(c).model_dump(), b, principal_id="user-a",
                               runner_job_ref="synthetic-run", now=NOW)
    assert result["issues"] == ["SELECTED_BRANCH_CHANGED"]
    b["selections"] = c["selections"]; b["application"]["branch_ref"] = b["context"]["branch_ref"] = "central-design"
    result = bind_session_form(seal_capture(c).model_dump(), b, principal_id="user-a",
                               runner_job_ref="synthetic-run", now=NOW)
    assert result["status"] == "prepared" and result["request"]["snapshot"]["branch_ref"] == "central-design"
    assert result["request"]["snapshot"]["completeness"] == "partial"


def test_missing_duplicate_and_custom_controls_remain_unconfirmed(page):
    login(page)
    assert page.evaluate(READER, "#missing")["unread_reasons"] == ["FORM_NOT_PRESENT"]
    page.evaluate("document.body.insertAdjacentHTML('beforeend','<form></form>')")
    assert page.evaluate(READER, "form")["unread_reasons"] == ["FORM_SELECTOR_AMBIGUOUS"]
    page.locator("#application").evaluate("f=>f.insertAdjacentHTML('beforeend', '<label>중복<input id=mail></label><div contenteditable>PRIVATE_CUSTOM_ANSWER</div><iframe></iframe>')")
    result = page.evaluate(READER, "#application")
    assert "DUPLICATE_CONTROL_REF" in result["unread_reasons"]
    assert "CUSTOM_OR_EMBEDDED_CONTROL" in result["unread_reasons"]
    assert "PRIVATE_" not in json.dumps(result)


def test_description_cannot_reference_input_value(page):
    login(page)
    page.locator("#motivation").evaluate("e=>e.setAttribute('aria-describedby','motivation mail')")
    result = page.evaluate(READER, "#application")
    assert next(f for f in result["fields"] if f["control_ref"] == "motivation")["description"] == ""
    assert "PRIVATE_" not in json.dumps(result)
