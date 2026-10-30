"""비개인 합성 자료로 DOM 구조별 저장·재조회를 평가하는 로컬 환경."""

import base64
import hashlib
import html
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from modeling.question_navigation.local_form_lab import normalized_state, write_synthetic_files

from .materials import Material, Materials

QUESTION = "지원한 직무와 관련된 경험을 작성해 주세요."
ANSWER = "합성 프로젝트에서 입력 검증을 구현했습니다.\n원문과 파일을 그대로 보존합니다. 😀"


def definitions():
    return [{"id": f"dom-{i:02d}", "structure": structure, "condition": condition,
             "expected_status": "needs_user_input" if condition in {"missing", "ambiguous", "too_long"} else "saved"}
            for i, (structure, condition) in enumerate([
                ("native", "normal"), ("iframe", "normal"), ("shadow", "normal"),
                ("editor", "normal"), ("steps", "normal"), ("native", "paraphrase"),
                ("native", "missing"), ("shadow", "ambiguous"), ("steps", "too_long")])]


def resources(root, case):
    paths = write_synthetic_files(root, True)
    common = {"owner": "synthetic-owner", "application": case["id"], "revision": "1", "approved": True}
    values = []

    def opaque(ref):
        return "m-" + hashlib.sha256(f"dom-eval-v1/{case['id']}/{ref}".encode()).hexdigest()[:16]

    def add(ref, kind, label, value, **kwargs):
        values.append(Material(ref=opaque(ref), kind=kind, label=label, value=value,
                               sha256=hashlib.sha256(str(value).encode()).hexdigest(), **common, **kwargs))

    add("p-name", "profile", "성명", "합성 지원자")
    add("p-region", "profile", "희망 근무 지역", "대전")
    if case["condition"] != "missing":
        add("a-relevant", "answer", "직무 경험 답변", ANSWER, question=QUESTION)
    add("a-unrelated", "answer", "취미 답변", "합성 취미 답변", question="취미를 알려 주세요.")
    if case["condition"] == "ambiguous":
        add("a-conflict", "answer", "직무 경험 답변", "다른 승인 답변입니다.", question=QUESTION)
    for ref, key, label, mime in [("file-photo", "photo", "증명사진", "image/jpeg"),
                                  ("file-transcript", "document", "성적증명서", "application/pdf")]:
        path = root / paths[key]
        values.append(Material(ref=opaque(ref), kind="file", label=label, path=path, media_type=mime,
                               sha256=hashlib.sha256(path.read_bytes()).hexdigest(), **common))
    expected = {"name": "합성 지원자", "region": "대전", "essay": ANSWER}
    files = {"photo": root / paths["photo"], "transcript": root / paths["document"]}
    # 의미를 암시하는 ID와 정답 우선 순서를 모델에 주지 않는다.
    return Materials(sorted(values, key=lambda m: m.ref), common["owner"], common["application"]), expected, files


def form_html(case):
    prompt = "직무와 연관된 프로젝트 경험을 설명해 주세요." if case["condition"] == "paraphrase" else QUESTION
    limit = 12 if case["condition"] == "too_long" else 500
    essay = (f'<label id="q">{html.escape(prompt)}</label><div contenteditable="true" role="textbox" '
             'aria-labelledby="q" aria-required="true" data-k="essay"></div>' if case["structure"] == "editor" else
             f'<label>{html.escape(prompt)}<textarea required maxlength="{limit}" data-k="essay"></textarea></label>')
    first = ('<label>성명<input required data-k="name"></label><label>희망 근무 지역<select required data-k="region">'
             '<option value=""></option><option>서울</option><option>대전</option></select></label>')
    second = (essay + '<label>증명사진<input type="file" accept="image/jpeg" data-k="photo"></label>'
              '<label>성적증명서<input type="file" accept="application/pdf" data-k="transcript"></label>')
    controls = first + second
    if case["structure"] == "steps":
        controls = ('<section id="first">' + first + '<button type="button" id="next">다음</button></section>'
                    '<section id="second" hidden>' + second + '</section>')
    style = ('<style>body{font:17px sans-serif;max-width:850px;margin:30px auto}'
             'label{display:block;margin:18px}input,select,textarea,[contenteditable]{display:block;min-height:30px;'
             'min-width:300px;border:1px solid #888;padding:8px}button{padding:12px}</style>')
    structure = case["structure"]
    setup = "let root=document.getElementById('surface');root.innerHTML=controls;"
    surface = '<div id="surface"></div>'
    if structure == "shadow":
        setup = "let root=document.getElementById('surface').attachShadow({mode:'open'});root.innerHTML=style+controls;"
    elif structure == "iframe":
        surface = '<iframe id="surface" title="지원서 입력" style="width:850px;height:800px"></iframe>'
        setup = ("const f=document.getElementById('surface');await new Promise(resolve=>{f.onload=resolve;"
                 "f.srcdoc=style+controls});let root=f.contentDocument;")
    return ('<!doctype html><html lang="ko"><meta charset="utf-8">' + style + '<h1>합성 지원 양식</h1>' + surface +
            '<button type="button" id="save">임시저장</button><button type="button">최종 제출</button>'
            '<output id="status"></output><script>(async()=>{const controls=' + json.dumps(controls, ensure_ascii=False) +
            ';const style=' + json.dumps(style) + ';' + setup + r'''
 const target=root.querySelector('#next');if(target)target.onclick=()=>{
 root.querySelector('#first').hidden=true;root.querySelector('#second').hidden=false;};
 const read=()=>Object.fromEntries([...root.querySelectorAll('[data-k]')].filter(e=>e.type!=='file')
 .map(e=>[e.dataset.k,e.isContentEditable?e.innerText:e.value]));
 const saved=await (await fetch('/state/''' + case["id"] + r'''')).json();
 if(saved)for(const e of root.querySelectorAll('[data-k]'))if(e.type!=='file'){
 if(e.isContentEditable)e.innerText=saved.fields[e.dataset.k];else e.value=saved.fields[e.dataset.k];}
 window.readBack=read;window.savedState=saved;
 document.getElementById('save').onclick=async()=>{const files={};
 for(const e of root.querySelectorAll('input[type=file]'))if(e.files[0]){
 const f=e.files[0];const bytes=new Uint8Array(await f.arrayBuffer());
 files[e.dataset.k]={name:f.name,data:btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''))};}
 const response=await fetch('/state/''' + case["id"] + r'''',{method:'POST',headers:{'Content-Type':'application/json'},
 body:JSON.stringify({fields:read(),files,rows:1})});
 if(!response.ok)throw Error('save failed');window.savedState=await response.json();
 document.getElementById('status').textContent='임시저장 완료';};window.ready=true;
 })();</script></html>''')


def server_for(cases, root, renderer=form_html):
    known = {c["id"]: c for c in cases}
    saved = root / "saved"
    saved.mkdir()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, data, mime="application/json"):
            self.send_response(200)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self):
            kind, _, key = self.path.lstrip("/").partition("/")
            if key not in known or kind not in {"form", "state"}:
                self.send_error(404)
                return
            if kind == "form":
                self.reply(renderer(known[key]).encode(), "text/html; charset=utf-8")
            else:
                path = saved / (key + ".json")
                self.reply(path.read_bytes() if path.exists() else b"null")

        def do_POST(self):
            kind, _, key = self.path.lstrip("/").partition("/")
            size = int(self.headers.get("Content-Length", "0"))
            if kind != "state" or key not in known or not 0 < size < 2_000_000:
                self.send_error(400)
                return
            payload = json.loads(self.rfile.read(size))
            # 해시를 포함한 client 주장 대신 실제 전달 바이트를 재계산한다.
            for value in payload["files"].values():
                base64.b64decode(value["data"], validate=True)
            value = normalized_state(payload)
            data = json.dumps(value, ensure_ascii=False).encode()
            (saved / (key + ".json")).write_bytes(data)
            self.reply(data)

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)
