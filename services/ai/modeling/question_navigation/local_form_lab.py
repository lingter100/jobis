"""로그인 없는 합성 폼의 실제 브라우저 행동·저장·재조회 자료 생성.

모델 평가가 아닌 스크립트 정답 시연이다. 실제 지원/제출 API를 호출하지 않는다.
"""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import random
import threading
import time
from collections import Counter
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from modeling.question_navigation.public_browser_data import digest, write_json

TEMPLATES = [
    ("contact", "train", "이름", "이메일", "체험자", "sample@example.invalid"),
    ("education", "train", "학교명", "전공", "가상대학교", "컴퓨터공학"),
    ("employment", "train", "회사명", "담당 업무", "가상회사", "테스트 자동화"),
    ("membership", "train", "단체명", "소속 부서", "예시협회", "기술팀"),
    ("conference", "train", "발표 제목", "발표 개요", "브라우저 검증", "합성 양식에서 동작을 확인한다."),
    ("supplier", "train", "거래처명", "취급 품목", "합성공급사", "시험장비"),
    ("grant", "dev", "연구 과제명", "신청 사유", "양식 처리 연구", "파일 저장 검증을 위한 합성 사례"),
    ("archive", "test", "자료 제목", "자료 설명", "기록물 예제", "실제 개인 자료를 포함하지 않는다."),
]

HTML = r'''<!doctype html><html lang="ko"><meta charset="utf-8">
<title>로컬 합성 양식</title><style>
body{font-family:Arial,sans-serif;max-width:920px;margin:25px auto;padding:20px;background:#f4f6fb}
form{background:white;padding:24px;border:1px solid #ccd4de}label{display:block;margin:15px 0}
input,textarea,select{display:block;padding:8px;margin-top:6px;max-width:95%;width:360px}
input[type=checkbox]{display:inline;width:auto}button{padding:12px;margin:8px;border:1px solid #657ab5}
.row{padding:12px;background:#f2f4f8;margin:8px 0}.layout1 label{padding-left:70px}
.layout2 .grid{display:grid;grid-template-columns:1fr 1fr}.layout3{border-left:18px solid #b0bfdb}
[hidden]{display:none!important}output{display:block;white-space:pre-wrap}h1{font-size:25px}
</style><h1>합성 자료 연습 양식</h1><p>외부 기관으로 보내지 않는 로컬 시험입니다.</p>
<form id="form"><section id="first"><h2>기본 정보</h2><div class="grid" id="fields"></div>
<label>거주 지역<select id="region"><option value="">선택</option><option>대전</option><option>서울</option></select></label>
<label>시작일<input id="date" type="date"></label>
<button type="button" id="next">상세 정보로 이동</button></section>
<section id="second" hidden><h2>상세 정보</h2>
<label><input id="proof" type="checkbox">증빙 자료 추가</label>
<div id="attachments" hidden><label>프로필 이미지<input id="photo" type="file" accept="image/png"></label>
<output id="photo-status"></output><label>증빙 문서<input id="document" type="file" accept="text/plain"></label>
<output id="document-status"></output></div>
<h3>활동 내역</h3><div id="rows"></div><button type="button" id="add">활동 추가</button>
<label>활동 경험과 배운 점 (500자 이내)<textarea id="essay" maxlength="500"></textarea></label>
<button type="button" id="back">기본 정보 보기</button><button type="button" id="save">임시저장</button>
<output id="saved-status"></output></section></form>
<script>
const config = __CONFIG__;
for(const [id,accept] of Object.entries(config.fileAccept||{}))document.getElementById(id).accept=accept;
const form=document.getElementById('form'); form.className='layout'+config.layout;
const fields=config.reverse?[['b',config.labelB],['a',config.labelA]]:[['a',config.labelA],['b',config.labelB]];
for(const [id,label] of fields){const l=document.createElement('label');l.textContent=label;
const el=document.createElement(id==='b'?'textarea':'input');el.id=id;l.append(el);document.getElementById('fields').append(l);}
let files={}, rows=0;
function addRow(){const i=rows++;const div=document.createElement('div');div.className='row';
const l=document.createElement('label');l.textContent='활동 '+(i+1)+' 이름';const el=document.createElement('input');el.id='activity-'+i;l.append(el);div.append(l);document.getElementById('rows').append(div);}
addRow();
document.getElementById('add').onclick=addRow;
document.getElementById('next').onclick=()=>{document.getElementById('first').hidden=true;document.getElementById('second').hidden=false;};
document.getElementById('back').onclick=()=>{document.getElementById('first').hidden=false;document.getElementById('second').hidden=true;};
document.getElementById('proof').onchange=()=>{document.getElementById('attachments').hidden=!document.getElementById('proof').checked;};
for(const id of ['photo','document'])document.getElementById(id).onchange=async()=>{
const file=document.getElementById(id).files[0];const bytes=new Uint8Array(await file.arrayBuffer());
files[id]={name:file.name,data:btoa(Array.from(bytes,x=>String.fromCharCode(x)).join(''))};
document.getElementById(id+'-status').textContent=file.name;};
document.getElementById('save').onclick=async()=>{
const fields={};for(const el of form.querySelectorAll('input,textarea,select'))if(el.type!=='file')fields[el.id]=el.type==='checkbox'?el.checked:el.value;
const res=await fetch('/state/'+config.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields,files,rows})});
if(!res.ok)throw Error('save_failed');const value=await res.json();document.getElementById('saved-status').textContent='저장 완료 '+value.revision;};
window.ready=false;
fetch('/state/'+config.id).then(r=>r.json()).then(state=>{
if(state){while(rows<state.rows)addRow();for(const [id,value] of Object.entries(state.fields)){const el=document.getElementById(id);if(el.type==='checkbox')el.checked=value;else el.value=value;}
files=state.files;document.getElementById('attachments').hidden=!state.fields.proof;
for(const [id,file] of Object.entries(files))document.getElementById(id+'-status').textContent=file.name+' SHA256 '+file.sha256;
document.getElementById('saved-status').textContent='저장본 불러옴 '+state.revision;}
window.loadedState=state;window.ready=true;});
</script></html>'''


def cases(variants: int) -> list[dict]:
    result = []
    for family_index, (family, split, label_a, label_b, a, b) in enumerate(TEMPLATES):
        for seed in range(variants):
            identifier = f"{family}-{seed:03d}"
            expected = {"a": f"{a} {seed + 1}", "b": b, "region": "대전" if seed % 2 else "서울",
                        "date": f"2026-10-{seed % 28 + 1:02d}", "proof": seed % 4 != 1,
                        "activity-0": f"합성 활동 {seed + 1}", "activity-1": f"추가 활동 {seed + 1}",
                        "essay": f"사례 {seed + 1}: 합성 자료를 입력하고 파일과 저장 결과를 대조했습니다."}
            result.append({"id": identifier, "family": family, "split": split, "expected": expected,
                           "provided_files": [["photo", "document"], [], ["photo"], ["document"]][seed % 4],
                           "config": {"id": identifier, "labelA": label_a, "labelB": label_b,
                                      "layout": family_index % 4, "reverse": bool(seed % 2)}})
    return result


def attachment_paths(root: Path, case: dict) -> dict[str, Path]:
    names = case.get("file_names", {"photo": "synthetic-photo.png", "document": "synthetic-evidence.txt"})
    paths = {}
    for key in case["provided_files"]:
        name = names[key]
        path = (root / name).resolve()
        if Path(name).name != name or not path.is_relative_to(root.resolve()):
            raise ValueError("첨부 원본 경로 이탈")
        paths[key] = path
    return paths


def write_synthetic_files(out: Path, binary_attachments: bool = False) -> dict[str, str]:
    from PIL import Image, ImageDraw

    image = Image.new("RGB", (120, 160), "#d2dfeb")
    ImageDraw.Draw(image).text((12, 65), "SYNTHETIC", fill="black")
    if binary_attachments:
        image.save(out / "synthetic-photo.jpg", quality=90)
        document = Image.new("RGB", (600, 840), "white")
        draw = ImageDraw.Draw(document)
        draw.text((40, 60), "SYNTHETIC ATTACHMENT - TEST ONLY", fill="black")
        draw.text((40, 100), "Not a diploma, transcript, certificate or personal record.", fill="black")
        draw.text((40, 140), "Used only to verify exact upload and saved file bytes.", fill="black")
        document.save(out / "synthetic-evidence.pdf", "PDF", resolution=72.0)
        return {"photo": "synthetic-photo.jpg", "document": "synthetic-evidence.pdf"}
    image.save(out / "synthetic-photo.png")
    (out / "synthetic-evidence.txt").write_text("합성 검증 문서. 실제 자격 또는 개인 증빙이 아님.\n", encoding="utf-8")
    return {"photo": "synthetic-photo.png", "document": "synthetic-evidence.txt"}


def normalized_state(payload: dict) -> dict:
    """실제 수신한 파일 바이트에서 해시를 만들며 클라이언트 해시는 믿지 않는다."""
    result = json.loads(json.dumps(payload))
    for item in result["files"].values():
        data = base64.b64decode(item["data"], validate=True)
        item["sha256"] = hashlib.sha256(data).hexdigest()
        item["size"] = len(data)
    result["revision"] = 1
    return result


def server_for(definitions: list[dict], out: Path) -> ThreadingHTTPServer:
    allowed = {c["id"]: c for c in definitions}
    saved = out / "saved"
    saved.mkdir()

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def reply(self, value: bytes, content_type: str):
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(value)))
            self.end_headers()
            self.wfile.write(value)

        def do_GET(self):
            path = urlsplit(self.path).path
            kind, _, identifier = path.lstrip("/").partition("/")
            if identifier not in allowed or kind not in {"form", "state"}:
                self.send_error(404)
                return
            if kind == "form":
                body = HTML.replace("__CONFIG__", json.dumps(allowed[identifier]["config"], ensure_ascii=False))
                self.reply(body.encode(), "text/html; charset=utf-8")
            else:
                file = saved / f"{identifier}.json"
                self.reply(file.read_bytes() if file.exists() else b"null", "application/json")

        def do_POST(self):
            path = urlsplit(self.path).path
            kind, _, identifier = path.lstrip("/").partition("/")
            if kind != "state" or identifier not in allowed:
                self.send_error(404)
                return
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size < 2_000_000:
                self.send_error(413)
                return
            state = normalized_state(json.loads(self.rfile.read(size)))
            file = saved / f"{identifier}.json"
            write_json(file, state)
            self.reply(file.read_bytes(), "application/json")

    return ThreadingHTTPServer(("127.0.0.1", 0), Handler)


def compare_saved(state: dict, expected: dict, files: dict) -> list[str]:
    errors = []
    if state.get("fields") != expected:
        errors.append("fields_differ")
    if set(state.get("files", {})) != set(files):
        errors.append("file_set_differs")
    for key, path in files.items():
        item = state.get("files", {}).get(key, {})
        if item.get("sha256") != digest(path) or item.get("size") != path.stat().st_size:
            errors.append(f"file_bytes_differ:{key}")
    return errors


def presentation_css(identifier: str, seed: int) -> str:
    rng = random.Random(f"{seed}:{identifier}")
    return (f"body{{max-width:{rng.randrange(780, 1060)}px;margin:{rng.randrange(20, 50)}px "
            f"{rng.randrange(12, 100)}px;font-size:{rng.randrange(14, 18)}px}}"
            f"form{{padding:{rng.randrange(24, 46)}px}}input,textarea,select{{width:{rng.randrange(270, 420)}px}}"
            f".row{{margin-left:{rng.randrange(0, 38)}px}}")


LAYOUT_PROFILES = ("standard", "columns", "long-form")


def validate_layout_profile(profile: str, training_only: bool, seed: int | None):
    if profile not in LAYOUT_PROFILES:
        raise ValueError("지원하지 않는 수집 배치")
    if profile != "standard" and (not training_only or seed is None):
        raise ValueError("추가 배치는 train 전용과 고정 layout seed 필요")


def training_presentation_css(identifier: str, seed: int, profile: str) -> str:
    base = presentation_css(identifier, seed)
    rng = random.Random(f"{profile}:{seed}:{identifier}")
    if profile == "standard":
        return base
    if profile == "columns":
        photo_column = 1 + rng.randrange(2)
        document_column = 3 - photo_column
        return base + (
            "body{max-width:1060px;margin:24px auto}form{padding:28px}"
            ".layout1 label{padding-left:0}form .grid{display:grid;grid-template-columns:1fr 1fr;gap:32px}"
            "input,textarea,select{width:88%;box-sizing:border-box}"
            "#attachments{display:grid;grid-template-columns:1fr 1fr;column-gap:32px;padding:22px}"
            f"#attachments label:first-of-type{{grid-area:1/{photo_column}}}"
            f"#attachments label:last-of-type{{grid-area:1/{document_column}}}"
            f"#photo-status{{grid-area:2/{photo_column}}}#document-status{{grid-area:2/{document_column}}}"
            "#attachments output{font-size:12px;overflow-wrap:anywhere}"
        )
    if profile == "long-form":
        inset = rng.randrange(80, 180)
        return base + (
            "form .grid{display:block}.layout1 label{padding-left:0}"
            "form label{margin:35px 0}#fields textarea{min-height:100px}"
            f"#attachments{{padding:25px 20px 35px {inset}px}}"
            "#attachments label{margin:55px 0}#attachments output{overflow-wrap:anywhere}"
            ".row{padding:28px;margin-bottom:32px}#essay{min-height:110px}"
        )
    raise ValueError("지원하지 않는 수집 배치")


def run(out: Path, variants: int, layout_seed: int | None = None, *, training_only: bool = False,
        binary_attachments: bool = False, layout_profile: str = "standard") -> dict:
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    if not 1 <= variants <= 30:
        raise ValueError("첫 수집은 템플릿별 1~30개 변형만 허용")
    validate_layout_profile(layout_profile, training_only, layout_seed)
    out.mkdir(parents=True, exist_ok=False)
    definitions = [case for case in cases(variants) if not training_only or case["split"] == "train"]
    names = write_synthetic_files(out, binary_attachments)
    if binary_attachments:
        for case in definitions:
            case["file_names"] = names
            case["config"]["fileAccept"] = {"photo": "image/jpeg", "document": "application/pdf"}
    if layout_seed is not None:
        for case in definitions:
            case["presentation_css"] = training_presentation_css(case["id"], layout_seed, layout_profile)
            case["layout_seed"] = layout_seed
            case["layout_profile"] = layout_profile
    write_json(out / "split-manifest.json", {x[0]: x[1] for x in TEMPLATES})
    write_json(out / "cases.json", definitions)
    server = server_for(definitions, out)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = f"http://127.0.0.1:{server.server_port}"
    results, counts = [], Counter()
    started = time.monotonic()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in definitions:
                folder = out / case["id"]
                folder.mkdir()
                ctx = browser.new_context(viewport={"width": 1200, "height": 900})
                ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                          else route.abort())
                ctx.tracing.start(screenshots=True, snapshots=True, sources=False)
                page = ctx.new_page()
                history, records = [], []
                expected = case["expected"]
                active_files = attachment_paths(out, case)
                url = f"{origin}/form/{case['id']}"
                goal = "제공된 합성 자료를 모두 입력하고 첨부한 뒤 임시저장하고 새 페이지에서 다시 확인하세요."

                def step(op, field=None, value=None, *, records=records, page=page, folder=folder,
                         case=case, expected=expected, history=history, goal=goal, active_files=active_files):
                    locator = page.locator(f"#{field}") if field else None
                    if locator and op != "scroll":
                        before_box = locator.bounding_box()
                        if before_box and (before_box["y"] < 0 or before_box["y"] + before_box["height"] > 900):
                            step("scroll", field)
                    # 앞선 스크롤이 기록을 추가한 뒤 번호를 정해야 화면 파일을 덮어쓰지 않는다.
                    index = len(records)
                    # 스크롤이 끝난 현재 viewport와 실제 DOM 관찰을 함께 보존한다.
                    screenshot = folder / f"{index:03d}-before.png"
                    page.screenshot(path=str(screenshot))
                    observation = page.locator("body").aria_snapshot()
                    box = locator.bounding_box() if locator else None
                    target = {"operation": op, "element_id": field, "value": value,
                              "box": box}
                    record = {"schema_version": "synthetic-browser-step.v1", "episode": case["id"],
                              "family": case["family"], "split": case["split"], "step_index": index,
                              "input": {"goal": goal, "materials": {
                                            case["config"]["labelA"]: expected["a"],
                                            case["config"]["labelB"]: expected["b"],
                                            "거주 지역": expected["region"], "시작일": expected["date"],
                                            "활동 내역": [expected["activity-0"], expected["activity-1"]],
                                            "활동 경험과 배운 점": expected["essay"]},
                                        "file_refs": {label: ref for label, ref in
                                                      [("프로필 이미지", "photo"), ("증빙 문서", "document")]
                                                      if ref in active_files},
                                        "history": list(history), "observation": observation,
                                        "screenshot": screenshot.name, "screenshot_sha256": digest(screenshot)},
                              "target": target, "origin": "scripted_synthetic_demonstration",
                              "training_status": "pending_episode_verification"}
                    begin = time.monotonic()
                    if op == "scroll":
                        before_y = page.evaluate("window.scrollY")
                        locator.scroll_into_view_if_needed()
                        target["delta_y"] = page.evaluate("window.scrollY") - before_y
                    elif op == "fill":
                        locator.fill(value)
                        if locator.input_value() != value:
                            raise AssertionError("fill_readback")
                    elif op == "select":
                        locator.select_option(label=value)
                        if locator.input_value() != value:
                            raise AssertionError("select_readback")
                    elif op == "check":
                        locator.check()
                        if not locator.is_checked():
                            raise AssertionError("check_readback")
                    elif op == "upload":
                        locator.set_input_files(str(active_files[value]))
                        page.wait_for_function("([id,name])=>document.getElementById(id+'-status').textContent===name",
                                               arg=[field, active_files[value].name])
                    elif op == "save_draft":
                        with page.expect_response(lambda r: r.url.endswith('/state/' + case['id'])
                                                  and r.request.method == 'POST') as response:
                            locator.click()
                        if response.value.status != 200:
                            raise AssertionError("save_status")
                        record["save_receipt_sha256"] = hashlib.sha256(response.value.body()).hexdigest()
                        page.get_by_text("저장 완료 1", exact=True).wait_for()
                    elif op == "click":
                        locator.click()
                    else:
                        raise ValueError(op)
                    record["elapsed_ms"] = round((time.monotonic() - begin) * 1000, 2)
                    record["after_observation"] = page.locator("body").aria_snapshot()
                    records.append(record)
                    history.append(target)

                try:
                    page.goto(url)
                    page.wait_for_function("window.ready===true")
                    if case.get("presentation_css"):
                        page.add_style_tag(content=case["presentation_css"])
                    for field in ["a", "b"]:
                        step("fill", field, expected[field])
                    step("select", "region", expected["region"])
                    step("fill", "date", expected["date"])
                    step("click", "next")
                    if active_files:
                        step("check", "proof")
                    for key in active_files:
                        step("upload", key, key)
                    step("fill", "activity-0", expected["activity-0"])
                    step("click", "add")
                    step("fill", "activity-1", expected["activity-1"])
                    step("fill", "essay", expected["essay"])
                    step("save_draft", "save")
                    page.screenshot(path=str(folder / "before-reopen.png"))
                    reopen_record = {"schema_version": "synthetic-browser-step.v1", "episode": case["id"],
                                     "family": case["family"], "split": case["split"], "step_index": len(records),
                                     "input": {"goal": goal, "history": list(history),
                                               "observation": page.locator("body").aria_snapshot(),
                                               "screenshot": "before-reopen.png",
                                               "screenshot_sha256": digest(folder / "before-reopen.png")},
                                     "target": {"operation": "reopen_draft", "path": f"/form/{case['id']}"},
                                     "origin": "scripted_synthetic_demonstration"}
                    # 원래 페이지 메모리/localStorage를 공유하지 않는 새 context에서 서버 저장본을 검증한다.
                    fresh = browser.new_context(viewport={"width": 1200, "height": 900})
                    fresh.tracing.start(screenshots=True, snapshots=True, sources=False)
                    fresh.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                                else route.abort())
                    again = fresh.new_page()
                    again.goto(url)
                    again.wait_for_function("window.ready===true")
                    state = again.evaluate("window.loadedState")
                    errors = compare_saved(state, expected, active_files)
                    observed = again.locator("form").evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
                    if observed != expected:
                        errors.append("reopened_dom_differs")
                    write_json(folder / "reopened-state.json", state)
                    again.locator("#next").click()
                    again.screenshot(path=str(folder / "reopened.png"), full_page=True)
                    reopen_record["after_observation"] = again.locator("body").aria_snapshot()
                    fresh.tracing.stop(path=str(folder / "reopen-trace.zip"))
                    fresh.close()
                    if errors:
                        raise AssertionError(",".join(errors))
                    records.append(reopen_record)
                    for record in records:
                        record["verification"] = "step_readback_and_fresh_context_persistence"
                        record["training_status"] = "synthetic_execution_verified_model_format_pending"
                        counts[case["split"] + ":" + record["target"]["operation"]] += 1
                    results.append({"episode": case["id"], "family": case["family"], "split": case["split"],
                                    "status": "verified", "actions": len(records),
                                    "files_sha256": {k: digest(v) for k, v in active_files.items()}})
                except (AssertionError, ValueError, OSError, PlaywrightError) as exc:
                    results.append({"episode": case["id"], "status": "failed", "error": str(exc)})
                    page.screenshot(path=str(folder / "failure.png"))
                finally:
                    write_json(folder / "steps.json", records)
                    ctx.tracing.stop(path=str(folder / "trace.zip"))
                    ctx.close()
                    write_json(out / "progress.json", results)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    report = {"episodes": len(results), "verified_episodes": sum(r["status"] == "verified" for r in results),
              "template_configurations": len({case["family"] for case in definitions}), "independent_real_sites": 0,
              "action_counts": dict(counts), "verified_actions": sum(counts.values()),
              "elapsed_seconds": round(time.monotonic() - started, 2), "model_runs": 0,
              "layout_seed": layout_seed, "layout_profile": layout_profile,
              "training_only": training_only, "binary_attachments": binary_attachments,
              "synthetic_only": True, "results": results}
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--variants", type=int, default=4)
    parser.add_argument("--layout-seed", type=int, help="위치·폭·여백의 재현 가능한 합성 변형")
    parser.add_argument("--layout-profile", choices=LAYOUT_PROFILES, default="standard")
    parser.add_argument("--training-only", action="store_true", help="고정 dev/test를 보존하고 train 양식만 수집")
    parser.add_argument("--binary-attachments", action="store_true", help="실제 개인정보 없는 JPEG/PDF 합성 파일 첨부")
    args = parser.parse_args()
    result = run(args.out, args.variants, args.layout_seed, training_only=args.training_only,
                 binary_attachments=args.binary_attachments, layout_profile=args.layout_profile)
    print(json.dumps({k: v for k, v in result.items() if k != "results"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
