"""현재 DOM의 요소 핸들과 모델에 공개할 관찰을 분리한다."""

from dataclasses import dataclass, field
from urllib.parse import urlsplit
from uuid import uuid4

META = r"""e => {
 const root=e.getRootNode();
 const lookup=id=>root.getElementById?.(id)||e.ownerDocument.getElementById(id);
 const text=n=>{if(!n)return '';const c=n.cloneNode(true);
   c.querySelectorAll?.('input,textarea,select,script,style,[contenteditable]').forEach(x=>x.remove());
   return (c.textContent||'').trim().slice(0,4000)};
 const refs=a=>(e.getAttribute(a)||'').split(/\s+/).filter(Boolean).map(id=>text(lookup(id))).filter(Boolean).join('\n');
 const tag=e.tagName.toLowerCase(),type=(e.type||e.getAttribute('type')||'').toLowerCase();
 const editable=e.isContentEditable;
 const label=refs('aria-labelledby')||e.getAttribute('aria-label')||
   [...(e.labels||[])].map(text).filter(Boolean).join('\n')||
   ((tag==='button'||e.getAttribute('role')==='button')?text(e):'');
 const kind=type==='file'?'file':type==='checkbox'?'checkbox':type==='radio'?'radio':
   tag==='select'?'select':tag==='button'||type==='submit'||e.getAttribute('role')==='button'?'button':
   editable?'editor':tag==='textarea'?'textarea':'text';
 return {label,kind,type,description:refs('aria-describedby'),group:text(e.closest('fieldset')?.querySelector('legend')),
   required:!!e.required||e.getAttribute('aria-required')==='true',
   max_length:e.hasAttribute('maxlength')?Number(e.getAttribute('maxlength')):null,
   accept:e.getAttribute('accept')||'',readonly:!!e.readOnly,disabled:!!e.disabled||e.getAttribute('aria-disabled')==='true',
   checked:['checkbox','radio'].includes(kind)?!!e.checked:null,
   has_value:['checkbox','radio'].includes(kind)?!!e.checked:kind==='file'?!!e.files?.length:editable?!!e.textContent:!!e.value,
   options:tag==='select'?[...e.options].map(o=>({label:o.label,disabled:o.disabled})):[]};
}"""


def origin(url):
    p = urlsplit(url)
    return f"{p.scheme}://{p.netloc}"


def frame_origin(frame):
    while frame.url in {"about:blank", "about:srcdoc"} and frame.parent_frame is not None:
        frame = frame.parent_frame
    return origin(frame.url)


def signature(meta):
    return {k: v for k, v in meta.items() if k not in {"checked", "has_value", "ref", "frame", "allowed_action"}}


def button_action(label):
    import re
    if re.search(r"제출|지원하기|동의|삭제|결제|submit|delete|pay", label, re.IGNORECASE):
        return None
    for action, pattern in (("save_draft", r"^(임시\s*저장|Save draft)$"),
                            ("next", r"^(다음(?: 단계)?|Next)$"),
                            ("add_row", r"^(?:경력|학력|활동|자격증)\s*추가$")):
        if re.fullmatch(pattern, label, re.IGNORECASE):
            return action
    return None


@dataclass
class Snapshot:
    data: dict
    handles: dict = field(repr=False)
    urls: dict = field(repr=False)
    states: dict = field(repr=False)
    used: bool = False

    def close(self):
        for handle in self.handles.values():
            handle.dispose()
        self.handles.clear()
        self.used = True


def observe(page, allowed_origins: set[str]) -> Snapshot:
    if origin(page.url) not in allowed_origins:
        raise ValueError("ORIGIN_NOT_ALLOWED")
    rows, handles, urls, states, unread = [], {}, {}, {}, []
    for index, frame in enumerate(page.frames):
        effective_origin = frame_origin(frame)
        if effective_origin not in allowed_origins:
            unread.append("FRAME_ORIGIN_NOT_ALLOWED")
            continue
        # Playwright CSS는 open Shadow DOM을 순회한다. 닫힌 root의 존재/내용은 이 관찰로 보장하지 않는다.
        elements = frame.locator('input,textarea,select,button,[contenteditable="true"],[role="button"]').element_handles()
        if len(elements) > 256:
            raise ValueError("FORM_TOO_LARGE")
        for handle in elements:
            if not handle.is_visible():
                handle.dispose()
                continue
            meta = handle.evaluate(META)
            if meta["type"] in {"password", "hidden", "reset"} or meta["disabled"] or meta["readonly"]:
                handle.dispose()
                continue
            if not meta["label"]:
                unread.append("CONTROL_LABEL_MISSING")
                handle.dispose()
                continue
            ref = f"f{index}-e{len(rows)}"
            meta.update(ref=ref, frame=index)
            if meta["kind"] == "button":
                meta["allowed_action"] = button_action(meta["label"])
            rows.append(meta)
            handles[ref] = handle
            urls[ref] = (frame, frame.url)
            states[ref] = handle.evaluate("e=>e.isContentEditable?e.innerText:(e.type==='file'?[...e.files].map(f=>[f.name,f.size]):e.value)")
    contexts = [(r["frame"], r["group"], r["label"], r["kind"]) for r in rows if r["kind"] != "button"]
    if len(contexts) != len(set(contexts)):
        unread.append("DUPLICATE_CONTROL_CONTEXT")
    return Snapshot({"version": "dom-form.v1", "snapshot_id": uuid4().hex, "url": page.url,
                     "elements": rows, "unread_reasons": sorted(set(unread)), "scope": "visible_step"},
                    handles, urls, states)


def questions(snapshot):
    """장문 칸을 문항 후보로 반환한다. 전체 지원 흐름 완료와 구분한다."""
    return [{"field_ref": row["ref"], "text": row["label"], "required": row["required"],
             "max_length": row["max_length"], "length_unit": "utf16_code_units" if row["max_length"] is not None else None}
            for row in snapshot.data["elements"] if row["kind"] in {"textarea", "editor"}]
