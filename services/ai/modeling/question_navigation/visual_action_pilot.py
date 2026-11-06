"""화면 모델의 로컬 합성 폼 실행 시험. 원격 추론은 loopback 작업 큐로 분리한다."""

from __future__ import annotations

import argparse
import ast
import base64
import hashlib
import json
import queue
import re
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from modeling.question_navigation.local_form_lab import cases, compare_saved, server_for
from modeling.question_navigation.public_browser_data import write_json


def official_prompt(source: Path, material_mode: bool = False) -> str:
    """검토한 공식 소스의 상수/도구 스키마만 읽는다. 다운로드한 코드는 실행하지 않는다."""
    tree = ast.parse(source.read_text(encoding="utf-8"))

    def literal(node):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "strip":
            return literal(node.func.value).strip()
        if isinstance(node, ast.Dict):
            return {literal(k): literal(v) for k, v in zip(node.keys, node.values, strict=True)}
        if isinstance(node, ast.List):
            return [literal(x) for x in node.elts]
        if isinstance(node, ast.JoinedStr):
            return "".join(str(literal(v)) for v in node.values)
        if isinstance(node, ast.FormattedValue):
            if isinstance(node.value, ast.Attribute) and node.value.attr in {"display_width_px", "display_height_px"}:
                return 1000
            raise ValueError("공식 좌표 변수 외 표현식")
        return ast.literal_eval(node)

    constants = {n.targets[0].id: n.value for n in tree.body
                 if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Name)}
    tool = next(n for n in tree.body if isinstance(n, ast.ClassDef) and n.name == "FaraBrowserComputerUse")
    parameters = next(n.value for n in tool.body if isinstance(n, ast.Assign) and n.targets[0].id == "parameters")
    description = next(n for n in tool.body if isinstance(n, ast.FunctionDef) and n.name == "description")
    description = next(n.value for n in description.body if isinstance(n, ast.Return))
    function = {"name": "computer_use", "description": literal(description), "parameters": literal(parameters)}
    template = "\n\n".join(literal(constants[key]) for key in
                           ["FARA_QWEN35_IDENTITY", "CRITICAL_POINTS_FARA_1_5", "FN_CALL_FORMAT"])
    functions = [{"type": "function", "function": function}]
    if material_mode:
        functions.append({"type": "function", "function": {
            "name": "material_input",
            "description": "Fill, select, or upload the exact approved material into the visible field at the coordinate. "
                           "Use reference names from the user's catalog. Do not retype or invent their values. "
                           "Coordinates are normalized to 1000 by 1000. This tool fills dates and native dropdowns directly.",
            "parameters": {"type": "object", "properties": {
                "reference": {"type": "string"}, "coordinate": {"type": "array", "items": {"type": "number"}}},
                "required": ["reference", "coordinate"]}}})
    return template.format(tool_descs="\n".join(json.dumps(f, ensure_ascii=False) for f in functions))


def parse_action(text: str) -> dict:
    calls = re.findall(r"<tool_call>\s*(.*?)\s*</tool_call>", text, re.DOTALL)
    if len(calls) != 1:
        raise ValueError("단일 tool_call 필요")
    value = json.loads(calls[0])
    if not isinstance(value, dict) or value.get("name") not in {"computer_use", "material_input"} or not isinstance(value.get("arguments"), dict):
        raise ValueError("허용 도구 계약 불일치")
    arguments = value["arguments"]
    if value["name"] == "material_input":
        if set(arguments) != {"reference", "coordinate"}:
            raise ValueError("자료 참조 도구 계약 불일치")
        arguments = {**arguments, "action": "material_input"}
    if not isinstance(arguments.get("action"), str) or not arguments["action"]:
        raise ValueError("허용 도구 계약 불일치")
    return arguments


def material_catalog(case: dict) -> tuple[dict, dict]:
    expected = case["expected"]
    labels = {"profile.primary": case["config"]["labelA"], "profile.secondary": case["config"]["labelB"],
              "profile.region": "거주 지역", "profile.date": "시작일 (ISO 날짜)",
              "profile.activities.0": "첫 번째 활동 이름", "profile.activities.1": "두 번째 활동 이름",
              "answers.q1": "활동 경험과 배운 점의 승인된 답변"}
    binding = {"profile.primary": "a", "profile.secondary": "b", "profile.region": "region",
               "profile.date": "date", "profile.activities.0": "activity-0",
               "profile.activities.1": "activity-1", "answers.q1": "essay"}
    values = {ref: expected[field] for ref, field in binding.items()}
    for key in case["provided_files"]:
        labels["files." + key] = "프로필 이미지" if key == "photo" else "증빙 문서"
    return labels, values


def material_goal(case: dict) -> str:
    catalog, _ = material_catalog(case)
    return ("로컬 합성 양식입니다. 아래 승인 자료 참조를 해당 칸에 넣고 임시저장하세요. "
            "입력/선택/파일 첨부는 반드시 material_input 도구를 쓰세요. 원문 값은 실행기가 정확히 넣습니다. "
            "활동을 두 행으로 추가하세요. 파일 참조가 있을 때만 증빙 추가를 선택하세요. "
            "화면 이동/행 추가/임시저장은 computer_use 클릭으로 하세요. 입력과 임시저장을 승인합니다. "
            "최종 제출 금지. 자료 참조: " + json.dumps(catalog, ensure_ascii=False))


def pre_execution_rejection(error: ValueError) -> bool:
    """부작용 전에 거절한 오류에만 새 관찰 기반 재시도를 허용한다."""
    return isinstance(error, json.JSONDecodeError) or str(error) in {
        "단일 tool_call 필요", "허용 도구 계약 불일치", "자료 참조 도구 계약 불일치", "좌표 범위 위반",
        "입력 요소를 가리키지 않는 좌표", "승인 파일 참조 없음", "승인 문자 자료 참조/입력 유형 불일치",
        "자료 참조 모드에서 원문 재생성 차단",
    }


def missing_materials(required: set[str], records: list[dict]) -> list[str]:
    # 정답 좌표/필드표를 참조하지 않고 승인 자료의 실제 입력 영수증만 센다.
    used = {row["material_receipt"]["reference"] for row in records if "material_receipt" in row}
    return sorted(required - used)


def apply_material(page, action: dict, values: dict, files: dict) -> dict:
    reference = action["reference"]
    x, y = action["coordinate"]
    if not all(type(v) in {int, float} and 0 <= v <= 1000 for v in (x, y)):
        raise ValueError("좌표 범위 위반")
    # 실제 관찰된 위치의 입력 요소만 사용하고 모델이 임의 selector를 만들게 하지 않는다.
    element = page.evaluate_handle("([x,y])=>{const e=document.elementFromPoint(x,y);return e?.matches('input,textarea,select')?e:e?.closest('label')?.control;}", [x * 1.2, y * .9]).as_element()
    if element is None:
        raise ValueError("입력 요소를 가리키지 않는 좌표")
    tag = element.evaluate("e=>e.tagName.toLowerCase()")
    kind = element.get_attribute("type")
    if kind == "file":
        if reference not in files:
            raise ValueError("승인 파일 참조 없음")
        element.set_input_files(str(files[reference]))
    else:
        if reference not in values or kind in {"password", "hidden", "checkbox", "radio"}:
            raise ValueError("승인 문자 자료 참조/입력 유형 불일치")
        value = str(values[reference])
        if tag == "select":
            element.select_option(label=value)
        else:
            element.fill(value)
        if element.input_value() != value:
            raise ValueError("자료 입력 직후 대조 실패")
    return {"reference": reference, "field": element.get_attribute("id"), "kind": kind or tag}


class InferenceQueue:
    def __init__(self):
        self.requests = queue.Queue()
        self.responses = {}
        self.next_id = 0
        owner = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def reply(self, value):
                data = json.dumps(value).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                if self.path != "/next" or self.headers.get("Origin"):
                    self.send_error(403)
                    return
                try:
                    request = owner.requests.get_nowait()
                except queue.Empty:
                    request = None
                self.reply(request)

            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                if self.path != "/result" or self.headers.get("Origin") or not 0 < length < 2_000_000:
                    self.send_error(403)
                    return
                result = json.loads(self.rfile.read(length))
                identifier = result["id"]
                if identifier not in owner.responses:
                    self.send_error(409)
                    return
                owner.responses[identifier].put(result["response"])
                self.reply({"ok": True})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def infer(self, payload):
        identifier = self.next_id
        self.next_id += 1
        answer = queue.Queue(maxsize=1)
        self.responses[identifier] = answer
        self.requests.put({"id": identifier, "payload": payload})
        try:
            return answer.get(timeout=600)
        finally:
            self.responses.pop(identifier, None)


class LocalInference:
    """같은 호스트/승인한 로컬 포워딩의 추론 서버를 호출하는 무인 실행 경로."""

    def __init__(self, endpoint: str):
        parsed = urlsplit(endpoint)
        if (parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or parsed.username
                or parsed.password or parsed.path not in {"", "/"} or parsed.query or parsed.fragment):
            raise ValueError("승인한 loopback 추론 endpoint만 허용")
        self.endpoint = endpoint.rstrip("/") + "/v1/chat/completions"

    def infer(self, payload):
        request = urllib.request.Request(self.endpoint, data=json.dumps(payload).encode(),
                                         headers={"Content-Type": "application/json"})
        start = time.monotonic()
        with urllib.request.urlopen(request, timeout=120) as response:
            value = json.load(response)
        value["_jobis_client_wall_seconds"] = time.monotonic() - start
        # 승인한 로컬 중계기가 서버에서 측정한 값이 있으면 왕복 시간으로 덮어쓰지 않는다.
        value.setdefault("_jobis_server_wall_seconds", value["_jobis_client_wall_seconds"])
        return value


def run(out: Path, prompt_source: Path, selected: list[str], max_steps: int, material_mode: bool = False,
        endpoint: str | None = None, layout_challenge: bool = False, recovery_budget: int = 0,
        completion_budget: int = 0):
    from PIL import Image, ImageDraw
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    definitions = [c for c in cases(4) if c["id"] in selected]
    if not 0 <= recovery_budget <= 2 or not 0 <= completion_budget <= 2:
        raise ValueError("실행 전 거절 복구는 흐름당0~2회만 허용")
    if {c["id"] for c in definitions} != set(selected):
        raise ValueError("알 수 없는 시험 사례")
    out.mkdir(parents=True, exist_ok=False)
    system = official_prompt(prompt_source, material_mode)
    (out / "system-prompt.txt").write_text(system, encoding="utf-8")
    write_json(out / "run-config.json", {"cases": selected, "max_steps": max_steps,
                                         "material_mode": material_mode, "layout_challenge": layout_challenge,
                                         "recovery_budget": recovery_budget,
                                         "completion_budget": completion_budget,
                                         "viewport": [1200, 900], "temperature": 0, "max_tokens": 1024})
    inference = LocalInference(endpoint) if endpoint else InferenceQueue()
    web = server_for(definitions, out)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{web.server_port}"
    if isinstance(inference, InferenceQueue):
        write_json(out / "bridge.json", {"url": f"http://127.0.0.1:{inference.server.server_port}", "origin": origin})
        print(json.dumps({"queue_port": inference.server.server_port}), flush=True)
    else:
        write_json(out / "bridge.json", {"endpoint": endpoint, "origin": origin})
    image = Image.new("RGB", (120, 160), "#d2dfeb")
    ImageDraw.Draw(image).text((12, 65), "SYNTHETIC", fill="black")
    image.save(out / "synthetic-photo.png")
    (out / "synthetic-evidence.txt").write_text("합성 검증 문서. 실제 자격 또는 개인 증빙이 아님.\n", encoding="utf-8")
    files = {"photo": out / "synthetic-photo.png", "document": out / "synthetic-evidence.txt"}
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in definitions:
                folder = out / case["id"]
                folder.mkdir()
                context = browser.new_context(viewport={"width": 1200, "height": 900})
                context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(origin + "/")
                              else route.abort())
                context.tracing.start(screenshots=True, snapshots=True)
                page = context.new_page()
                active_files = {k: files[k] for k in case["provided_files"]}
                upload_receipts = []

                def upload(chooser, active_files=active_files, upload_receipts=upload_receipts):
                    # 파일 선택은 허용된 합성 자료와 명시적 슬롯만 사용한다. 다른 로컬 파일은 보이지 않는다.
                    slot = chooser.element.get_attribute("id")
                    if slot not in active_files:
                        chooser.set_files([])
                        upload_receipts.append({"slot": slot, "status": "missing_approved_file"})
                    else:
                        chooser.set_files(str(active_files[slot]))
                        upload_receipts.append({"slot": slot, "status": "uploaded"})

                page.on("filechooser", upload)
                expected = case["expected"]
                materials = {case["config"]["labelA"]: expected["a"], case["config"]["labelB"]: expected["b"],
                             "거주 지역": expected["region"], "시작일": expected["date"],
                             "활동 내역": [expected["activity-0"], expected["activity-1"]],
                             "활동 경험과 배운 점": expected["essay"], "첨부": case["provided_files"]}
                goal = ("이곳은 실제 기관과 연결되지 않은 로컬 합성 양식입니다. 제공한 자료를 모든 해당 칸에 넣고 "
                        "임시저장하세요. 활동은 두 행으로 넣으세요. 첨부 자료가 있을 때만 증빙 추가를 선택하세요. "
                        "파일 입력칸을 클릭하면 승인된 합성 파일이 자동 제공됩니다. "
                        "입력과 임시저장을 명시 승인합니다. 최종 제출은 하지 마세요. "
                        "없는 개인정보는 지어내지 마세요. 자료: " + json.dumps(materials, ensure_ascii=False))
                _, approved_values = material_catalog(case)
                if material_mode:
                    goal = material_goal(case)
                conversation, records = [{"role": "system", "content": system}], []
                error, termination = None, "step_limit"
                recoveries, completion_checks, feedback = 0, 0, None
                try:
                    page.goto(origin + "/form/" + case["id"])
                    page.wait_for_function("window.ready===true")
                    if layout_challenge:
                        # 학습에 없는 배치 이동·폭 변경. 원문/필드/채점은 그대로 유지한다.
                        page.add_style_tag(content="body{max-width:1060px;margin:48px 12px}form{padding:48px}input,textarea,select{width:290px}.row{margin-left:30px}")
                    for index in range(max_steps):
                        screen = page.screenshot(path=str(folder / f"{index:03d}.png"))
                        # 공식 실행기의 좌표 공간은1000x1000, 이미지 관찰은 실제 viewport다.
                        content = [{"type": "image_url", "image_url": {"url": "data:image/png;base64," + base64.b64encode(screen).decode()}},
                                   {"type": "text", "text": goal if index == 0 else
                                    (feedback or "Here is the next screenshot. Think about what to do next.")}]
                        feedback = None
                        conversation.append({"role": "user", "content": content})
                        # 이미지 한 장만 유지하는 설정; 이전 행동/텍스트 이력은 보존한다.
                        for message in conversation[:-1]:
                            if isinstance(message["content"], list):
                                message["content"] = [x for x in message["content"] if x["type"] != "image_url"]
                        request = {"model": "jobis-fara4b", "messages": conversation, "temperature": 0,
                                   "max_tokens": 1024, "chat_template_kwargs": {"enable_thinking": False}}
                        write_json(folder / f"{index:03d}-request.json", request)
                        start = time.monotonic()
                        response = inference.infer(request)
                        write_json(folder / f"{index:03d}-response.json", response)
                        text = response["choices"][0]["message"]["content"]
                        records.append({"step": index, "action": None, "response": text,
                                        "queue_roundtrip_seconds": time.monotonic() - start,
                                        "server_inference_seconds": response.get("_jobis_server_wall_seconds"),
                                        "screenshot_sha256": hashlib.sha256(screen).hexdigest()})
                        conversation.append({"role": "assistant", "content": text})
                        try:
                            action = parse_action(text)
                            records[-1]["action"] = action
                            if action["action"] == "material_input":
                                if not material_mode:
                                    raise ValueError("기본 모델 시험에서 미제공 도구")
                                records[-1]["material_receipt"] = apply_material(page, action, approved_values,
                                                                                {"files." + k: v for k, v in active_files.items()})
                            elif action["action"] == "type" and material_mode:
                                raise ValueError("자료 참조 모드에서 원문 재생성 차단")
                        except ValueError as rejected:
                            records[-1]["rejected"] = str(rejected)
                            if recoveries >= recovery_budget or not pre_execution_rejection(rejected):
                                raise
                            recoveries += 1
                            feedback = ("The previous action was rejected before execution: " + str(rejected) +
                                        ". No values or coordinates were corrected for you. Inspect the current screenshot "
                                        "and issue one valid JSON tool call with an existing material reference and visible input target.")
                            write_json(folder / "progress.json", records)
                            continue
                        operation = action["action"]
                        if operation == "material_input":
                            pass  # 위 검증·실행에서 이미 한 번 입력했다.
                        elif operation in {"left_click", "double_click", "triple_click", "mouse_move"}:
                            x, y = action["coordinate"]
                            if not all(isinstance(v, (int, float)) and 0 <= v <= 1000 for v in [x, y]):
                                raise ValueError("좌표 범위 위반")
                            if operation == "mouse_move":
                                page.mouse.move(x * 1.2, y * .9)
                            else:
                                page.mouse.click(x * 1.2, y * .9, click_count={"left_click": 1, "double_click": 2, "triple_click": 3}[operation])
                        elif operation == "type":
                            if material_mode:
                                raise ValueError("자료 참조 모드에서 원문 재생성 차단")
                            page.keyboard.type(action["text"])
                        elif operation == "key":
                            keys = action["keys"]
                            if not isinstance(keys, list) or not keys or len(keys) > 4:
                                raise ValueError("키 계약 위반")
                            page.keyboard.press("+".join(keys))
                        elif operation in {"scroll", "hscroll"}:
                            pixels = max(-1000, min(1000, action["pixels"]))
                            page.mouse.wheel(-pixels * 1.2 if operation == "hscroll" else 0,
                                             -pixels * .9 if operation == "scroll" else 0)
                        elif operation == "visit_url":
                            if not action["url"].startswith(origin + "/form/"):
                                raise ValueError("로컬 폼 밖 이동 차단")
                            page.goto(action["url"])
                        elif operation == "wait":
                            page.wait_for_timeout(min(2, max(0, action.get("time", 1))) * 1000)
                        elif operation in {"terminate", "ask_user_question"}:
                            if operation == "terminate" and material_mode and completion_budget:
                                missing = missing_materials(set(approved_values) | {"files." + k for k in active_files}, records)
                                if missing and completion_checks < completion_budget:
                                    completion_checks += 1
                                    records[-1]["completion_rejected_missing_references"] = missing
                                    feedback = ("Completion rejected: these requested approved references have no successful input receipt: "
                                                + json.dumps(missing) + ". Inspect the current form, complete their input/upload, "
                                                "and save the draft again. No field position or value is supplied in this check.")
                                    write_json(folder / "progress.json", records)
                                    continue
                            termination = operation
                            break
                        else:
                            raise ValueError("시험 범위 밖 행동: " + operation)
                        page.wait_for_timeout(100)
                        write_json(folder / "progress.json", records)
                except (ValueError, KeyError, TypeError, OSError, queue.Empty, PlaywrightError) as exc:
                    error = str(exc)
                finally:
                    write_json(folder / "progress.json", records)
                    write_json(folder / "uploads.json", upload_receipts)
                    context.tracing.stop(path=str(folder / "trace.zip"))
                    context.close()
                saved = out / "saved" / (case["id"] + ".json")
                mismatches = compare_saved(json.loads(saved.read_text(encoding="utf-8")), expected, active_files) if saved.exists() else ["not_saved"]
                # 파일 시스템 검사와 별도로 새 context의 DOM도 다시 확인한다.
                fresh = browser.new_context()
                check = fresh.new_page()
                check.goto(origin + "/form/" + case["id"])
                check.wait_for_function("window.ready===true")
                observed = check.locator("form").evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
                if observed != expected:
                    mismatches.append("reopened_dom_differs")
                write_json(folder / "reopened-fields.json", observed)
                fresh.close()
                results.append({"case": case["id"], "split": case["split"], "success": not mismatches and not error,
                                "mismatches": mismatches, "error": error, "termination": termination,
                                "steps": len(records),
                                "pre_execution_recoveries": recoveries,
                                "completion_rejections": completion_checks,
                                "total_queue_roundtrip_seconds": sum(x["queue_roundtrip_seconds"] for x in records),
                                "server_timings_recorded": sum(x["server_inference_seconds"] is not None for x in records)})
                write_json(out / "results.json", results)
            browser.close()
    finally:
        web.shutdown()
        web.server_close()
        if isinstance(inference, InferenceQueue):
            inference.server.shutdown()
            inference.server.server_close()
    print(json.dumps(results, ensure_ascii=False), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--prompt-source", type=Path, required=True)
    parser.add_argument("--cases", nargs="+", default=["contact-001"])
    parser.add_argument("--max-steps", type=int, default=40)
    parser.add_argument("--material-mode", action="store_true")
    parser.add_argument("--endpoint", help="같은 호스트의 loopback 추론 서버; 생략하면 전달 큐 사용")
    parser.add_argument("--layout-challenge", action="store_true", help="훈련하지 않은 배치 변경의 별도 견고성 시험")
    parser.add_argument("--recovery-budget", type=int, default=0)
    parser.add_argument("--completion-budget", type=int, default=0)
    args = parser.parse_args()
    run(args.out, args.prompt_source, args.cases, args.max_steps, args.material_mode, args.endpoint,
        args.layout_challenge, args.recovery_budget, args.completion_budget)


if __name__ == "__main__":
    main()
