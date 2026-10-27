"""토스 공개 기본 지원서의 초기 DOM 관찰. 입력·동의·제출을 실행하지 않는다."""

import json
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx

from .form_observation import seal_observation
from .greenhouse_form import USER_AGENT, ObservationError, _robots_allowed
from .intake_contract import canonical_sha256, text_sha256
from .public_form import target

# 답변 value/파일/전체 HTML/스크립트를 반환하지 않는다. TDS의 표시 메타데이터만 읽는다.
READ_FORM = r"""() => {
 const forms = document.querySelectorAll('form');
 if (forms.length !== 1) return null;
 const form = forms[0], rows = [], seen = new Set();
 const visible = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
 for (const label of form.querySelectorAll('label')) {
   let box = label.parentElement;
   while (box && box !== form && !box.style.getPropertyValue('--pc-form-field-template-columns'))
     box = box.parentElement;
   if (!box || box === form || seen.has(box) || !visible(label)) continue;
   seen.add(box);
   const fields = Array.from(box.querySelectorAll('input,textarea,select'));
   if (!fields.length) continue;
   const field = fields.length === 1 ? fields[0] : null;
   const type = field?.tagName === 'TEXTAREA' ? 'textarea'
     : field?.tagName === 'SELECT' ? 'multi_value_single_select'
     : field?.type === 'file' ? 'input_file'
     : field && ['text','email','tel','url','number'].includes(field.type) ? 'input_text' : null;
   // 복합 경력/선택 위젯은 부분 확인으로 남기며 단일 자소서 입력으로 합치지 않는다.
   if (!type) continue;
   if (!visible(field) && type !== 'input_file' && type !== 'multi_value_single_select') continue;
   let block = box;
   while (block.parentElement && block.parentElement !== form) block = block.parentElement;
   const description = Array.from(block.querySelectorAll('p')).map(e=>e.textContent.trim()).join('\n');
   const max = field.getAttribute('maxlength');
   rows.push({label:label.textContent.trim(), description,
     required:label.hasAttribute('data-tds-desktop-label-required-state'),
     name:field.name || 'display-' + rows.length, type,
     maxlength:max && /^[0-9]{1,7}$/.test(max) ? Number(max) : null,
     choices:type === 'multi_value_single_select'
       ? Array.from(field.options).filter(o=>o.textContent.trim()).map(o=>({label:o.textContent.trim(),value:o.value})) : []});
 }
 return {rows, textareaCount:Array.from(form.querySelectorAll('textarea')).filter(visible).length,
   hasEmail:!!form.querySelector('input[name="fields.email"]'),
   hasSubmit:Array.from(form.querySelectorAll('button')).some(b=>b.textContent.trim()==='제출하기')};
}"""


def parse_form(url: str, metadata: dict, *, observed_at: str):
    platform, source, canonical = target(url)
    if platform != "toss" or url != canonical:
        raise ObservationError("SOURCE_TARGET_MISMATCH")
    if not isinstance(metadata, dict) or metadata.get("hasEmail") is not True or metadata.get("hasSubmit") is not True:
        raise ObservationError("APPLICATION_FORM_NOT_FOUND")
    rows = metadata.get("rows")
    if not isinstance(rows, list) or not rows or len(rows) > 256:
        raise ObservationError("UNSUPPORTED_QUESTION_SCHEMA")
    if sum(r.get("type") == "textarea" for r in rows) != metadata.get("textareaCount"):
        raise ObservationError("UNSUPPORTED_CONTROL_SCHEMA")
    questions, labels, projected = [], [], []
    for i, row in enumerate(rows):
        if (
            not isinstance(row, dict)
            or not isinstance(row.get("label"), str)
            or not row["label"]
            or type(row.get("required")) is not bool
            or row.get("type") not in {"textarea", "input_file", "input_text", "multi_value_single_select"}
        ):
            raise ObservationError("UNSUPPORTED_QUESTION_SCHEMA")
        # 투영된 필드만 보존하여 시험 입력에 끼어든 value도 저장하지 않는다.
        clean = {key: row[key] for key in ("label", "description", "required", "name", "type", "maxlength", "choices")}
        projected.append(clean)
        start = sum(len(label) + 1 for label in labels)
        labels.append(row["label"])
        questions.append(
            {
                "question_ref": "toss-"
                + canonical_sha256({"index": i, "name": row["name"], "label": row["label"]})[:24],
                "label": row["label"],
                "description": row["description"],
                "required": row["required"],
                "category": "questions",
                "answer_rule": "single",
                "kind": {
                    "textarea": "long_text",
                    "input_file": "attachment_or_text",
                    "input_text": "short_text",
                    "multi_value_single_select": "choice",
                }[row["type"]],
                "controls": [
                    {
                        "name": row["name"],
                        "type": row["type"],
                        "choices": row["choices"],
                        "page_match": "matched",
                        "html_maxlength": row["maxlength"],
                        "page_required": row["required"],
                    }
                ],
                "evidence_document": "question-labels",
                "start": start,
                "end": start + len(row["label"]),
                "quote": row["label"],
            }
        )
    documents = []
    for key, text in (
        ("application-page", json.dumps(projected, ensure_ascii=False, sort_keys=True, indent=2)),
        ("question-labels", "\n".join(labels)),
    ):
        if len(text) > 200_000:
            raise ObservationError("FORM_TOO_LARGE")
        documents.append({"document_id": key, "text": text, "sha256": text_sha256(text)})
    return seal_observation(
        {
            "contract_version": "application-form-observation.v1",
            "platform": platform,
            "source_key": source,
            "application_url": canonical,
            "observed_at": observed_at,
            "status": "observed",
            "scope": "application_form",
            "visibility": "public",
            "coverage": "initial_public_form_only",
            "unread_reasons": [
                "CONDITIONAL_FIELDS_NOT_EXERCISED",
                "CLIENT_VALIDATION_NOT_EXECUTED",
                "COMPOSITE_FIELDS_NOT_CAPTURED",
                "CONSENT_REQUIRES_SEPARATE_REVIEW",
            ],
            "documents": documents,
            "questions": questions,
            "central_binding": None,
            "review_approved": False,
            "no_questions_confirmed": False,
            "drafting_authorized": False,
            "submission_authorized": False,
        }
    )


def allowed_request(url: str, method: str, resource: str, job: str) -> bool:
    """페이지가 임의 호스트/내부 주소/쓰기 요청으로 브라우저를 전용하지 못하게 한다."""
    try:
        p = urlsplit(url)
        port = p.port
    except ValueError:
        return False
    if method != "GET" or p.scheme != "https" or p.username or p.password or port not in (None, 443):
        return False
    if p.netloc == "toss.im":
        return (
            (p.path == "/career/job-detail" and p.query == "job_id=" + job)
            or (p.path == "/career/apply/basic/" + job and not p.query)
            or (
                resource in {"script", "stylesheet", "font", "image"}
                and p.path.startswith("/career/new/static/")
                and not p.query
            )
        )
    if resource == "document":
        return False
    if p.netloc == "api-public.toss.im":
        return p.path == "/api/v3/ipd-eggnog/career/jobs/" + job and not p.query
    return p.netloc in {"static.toss.im", "assets-fe.toss.im", "polyfill-fe.toss.im", "storage-fe.toss.im"}


def observe(url: str, *, client=None, browser_factory=None):
    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    platform, source, canonical = target(url)
    if platform != "toss":
        raise ObservationError("SOURCE_TARGET_MISMATCH")
    job = source.split(":")[1]
    notice = "https://toss.im/career/job-detail?job_id=" + job
    if client is None:
        with httpx.Client(timeout=15, trust_env=False, headers={"User-Agent": USER_AGENT}) as fresh:
            return observe(canonical, client=fresh, browser_factory=browser_factory)
    if not _robots_allowed(client, "https://toss.im", ["/career/job-detail?job_id=" + job, urlsplit(canonical).path]):
        raise ObservationError("ROBOTS_DISALLOWED_OR_UNAVAILABLE")
    try:
        with (browser_factory or sync_playwright)() as runtime:
            browser = runtime.chromium.launch(headless=True)
            try:
                context = browser.new_context(service_workers="block", accept_downloads=False)
                context.route(
                    "**/*",
                    lambda route: (
                        route.continue_()
                        if allowed_request(route.request.url, route.request.method, route.request.resource_type, job)
                        else route.abort()
                    ),
                )
                page = context.new_page()
                page.set_default_timeout(15_000)
                response = page.goto(notice, wait_until="domcontentloaded", timeout=30_000)
                if not response or response.status != 200 or page.url != notice:
                    raise ObservationError("SOURCE_HTTP_UNAVAILABLE")
                # 링크 실재 여부를 확인한다. 다른 분기를 추측해 기본 양식으로 우회하지 않는다.
                link = page.locator(f'a[href="/career/apply/basic/{job}"]').first
                try:
                    link.wait_for(state="visible")
                except BrowserError as exc:
                    raise ObservationError("APPLICATION_BRANCH_UNSUPPORTED") from exc
                response = page.goto(canonical, wait_until="domcontentloaded", timeout=30_000)
                if not response or response.status != 200 or page.url != canonical:
                    raise ObservationError("SOURCE_TARGET_MISMATCH")
                page.locator('input[name="fields.email"]').wait_for(state="visible")
                page.get_by_role("button", name="제출하기", exact=True).wait_for(state="visible")
                metadata = page.evaluate(READ_FORM)
            finally:
                browser.close()
    except BrowserError as exc:
        raise ObservationError("SOURCE_UNAVAILABLE") from exc
    return parse_form(canonical, metadata, observed_at=datetime.now(UTC).isoformat())
