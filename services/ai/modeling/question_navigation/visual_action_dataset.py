"""검증한 합성 화면·행동을 자료 참조 도구의 영상 SFT 예제로 변환한다."""

from __future__ import annotations

import argparse
import json
import shutil
import threading
from collections import Counter
from pathlib import Path

from modeling.question_navigation.local_form_lab import attachment_paths, compare_saved, server_for
from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_pilot import (
    apply_material,
    material_catalog,
    material_goal,
    official_prompt,
)

BINDINGS = {"a": "profile.primary", "b": "profile.secondary", "region": "profile.region",
            "date": "profile.date", "activity-0": "profile.activities.0", "activity-1": "profile.activities.1",
            "essay": "answers.q1", "photo": "files.photo", "document": "files.document"}


def convert_action(record: dict, case: dict) -> dict:
    target = record["target"]
    operation, field = target["operation"], target.get("element_id")
    if operation == "reopen_draft":
        # 실제 재조회 동작을 모방하지 않는다. 저장 확인 화면의 파생 종료 정답이다.
        return {"name": "computer_use", "arguments": {"action": "terminate", "text": "임시저장 완료"}}
    if operation == "scroll":
        delta = target["delta_y"]
        if not delta or abs(delta) > 900:
            raise ValueError("재현할 수 없는 스크롤")
        return {"name": "computer_use", "arguments": {"action": "scroll", "pixels": -delta / .9}}
    box = target["box"]
    coordinate = [round((box["x"] + box["width"] / 2) / 1.2, 3),
                  round((box["y"] + box["height"] / 2) / .9, 3)]
    if not all(0 <= x <= 1000 for x in coordinate):
        raise ValueError("화면 밖 정답 좌표")
    if operation in {"fill", "select", "upload"}:
        if operation == "upload":
            if field not in case["provided_files"] or target["value"] != field:
                raise ValueError("파일 참조 불일치")
        elif target["value"] != case["expected"][field]:
            raise ValueError("원문 자료와 실제 행동 값 불일치")
        return {"name": "material_input", "arguments": {"reference": BINDINGS[field], "coordinate": coordinate}}
    if operation in {"check", "click", "save_draft"}:
        return {"name": "computer_use", "arguments": {"action": "left_click", "coordinate": coordinate}}
    raise ValueError("변환 불가 행동: " + operation)


def tool_text(action: dict) -> str:
    return "<tool_call>\n" + json.dumps(action, ensure_ascii=False) + "\n</tool_call>"


def validate_source(source: Path) -> list[dict]:
    report = json.loads((source / "report.json").read_text(encoding="utf-8"))
    definitions = json.loads((source / "cases.json").read_text(encoding="utf-8"))
    verified = {x["episode"]: x for x in report["results"] if x["status"] == "verified"}
    rows = []
    for case in definitions:
        if case["id"] not in verified:
            raise ValueError("검증 안 된 흐름")
        actual_files = {key: digest(path) for key, path in attachment_paths(source, case).items()}
        if actual_files != verified[case["id"]].get("files_sha256", {}):
            raise ValueError("수집 당시 첨부 원본 해시 불일치")
        steps = json.loads((source / case["id"] / "steps.json").read_text(encoding="utf-8"))
        names = set()
        for index, step in enumerate(steps):
            name = step["input"]["screenshot"]
            if Path(name).name != name or name in names or step["step_index"] != index:
                raise ValueError("중복/잘못된 화면 번호")
            names.add(name)
            if digest(source / case["id"] / name) != step["input"]["screenshot_sha256"]:
                raise ValueError("행동 전 화면 해시 불일치")
            if step["split"] != case["split"] or step["episode"] != case["id"]:
                raise ValueError("원래 분할/흐름 불일치")
            convert_action(step, case)
        rows.append({"case": case, "steps": steps})
    return rows


def build(source: Path, out: Path, prompt_source: Path) -> dict:
    from playwright.sync_api import sync_playwright

    rows = validate_source(source)
    out.mkdir(parents=True, exist_ok=False)
    system = official_prompt(prompt_source, material_mode=True)
    (out / "system-prompt.txt").write_text(system, encoding="utf-8")
    server = server_for([r["case"] for r in rows], out)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    exported, outcomes = [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for row in rows:
                case, steps = row["case"], row["steps"]
                _, values = material_catalog(case)
                files = attachment_paths(source, case)
                ctx = browser.new_context(viewport={"width": 1200, "height": 900})
                ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
                page = ctx.new_page()
                page.goto(origin + "/form/" + case["id"])
                page.wait_for_function("window.ready===true")
                if case.get("presentation_css"):
                    page.add_style_tag(content=case["presentation_css"])
                conversation = [{"role": "system", "content": system}]
                emitted = []
                for index, step in enumerate(steps):
                    action = convert_action(step, case)
                    args = action["arguments"]
                    if "coordinate" in args:
                        x, y = args["coordinate"]
                        actual = page.evaluate("([x,y])=>document.elementFromPoint(x,y)?.id", [x * 1.2, y * .9])
                        if actual != step["target"]["element_id"]:
                            raise ValueError(f"변환 좌표 재실행 불일치: {case['id']}:{index}:{actual}")
                    # 변환한 동작을 재실행하며 얻은 행동 전 화면. 원본과 해시 관계도 보존한다.
                    image_path = Path("images") / case["id"] / f"{index:03d}.png"
                    (out / image_path).parent.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(out / image_path))
                    content = [{"type": "image", "image": image_path.as_posix()},
                               {"type": "text", "text": material_goal(case) if index == 0 else
                                "Here is the next screenshot. Think about what to do next."}]
                    conversation.append({"role": "user", "content": content})
                    for message in conversation[:-1]:
                        if isinstance(message["content"], list):
                            message["content"] = [c for c in message["content"] if c["type"] != "image"]
                    emitted.append({"id": f"{case['id']}:{index}", "episode": case["id"], "split": case["split"],
                                    "origin": "replayed_synthetic_material_policy", "messages": json.loads(json.dumps(conversation)),
                                    "completion": tool_text(action), "image_sha256": digest(out / image_path),
                                    "source_step_sha256": digest(source / case["id"] / "steps.json"),
                                    "source_image_sha256": step["input"]["screenshot_sha256"],
                                    "derived_terminal": step["target"]["operation"] == "reopen_draft"})
                    if action["name"] == "material_input":
                        apply_material(page, args, values, {"files." + k: v for k, v in files.items()})
                    elif args["action"] == "left_click":
                        x, y = args["coordinate"]
                        page.mouse.click(x * 1.2, y * .9)
                    elif args["action"] == "scroll":
                        page.mouse.wheel(0, -args["pixels"] * .9)
                    elif args["action"] == "terminate":
                        page.get_by_text("저장 완료 1", exact=True).wait_for()
                    page.wait_for_timeout(120)
                    conversation.append({"role": "assistant", "content": tool_text(action)})
                ctx.close()
                fresh = browser.new_context()
                fresh.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
                check = fresh.new_page()
                check.goto(origin + "/form/" + case["id"])
                check.wait_for_function("window.ready===true")
                errors = compare_saved(check.evaluate("window.loadedState"), case["expected"], files)
                observed = check.locator("form").evaluate("f=>Object.fromEntries([...f.querySelectorAll('input,textarea,select')].filter(e=>e.type!=='file').map(e=>[e.id,e.type==='checkbox'?e.checked:e.value]))")
                if observed != case["expected"]:
                    errors.append("reopened_dom_differs")
                fresh.close()
                if errors:
                    raise ValueError(f"재실행 저장 실패: {case['id']}:{errors}")
                exported.extend(emitted)
                outcomes.append({"episode": case["id"], "split": case["split"], "verified": True, "examples": len(emitted)})
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    for split in ["train", "dev", "test"]:
        with (out / (split + ".jsonl")).open("w", encoding="utf-8", newline="\n") as handle:
            for example in exported:
                if example["split"] == split:
                    handle.write(json.dumps(example, ensure_ascii=False) + "\n")
    shutil.copyfile(source / "split-manifest.json", out / "split-manifest.json")
    report = {"schema_version": "visual-action-training.v1", "examples": len(exported),
              "counts": dict(Counter(x["split"] for x in exported)), "synthetic_only": True,
              "replay_verified": True, "results": outcomes,
              "source_report_sha256": digest(source / "report.json"),
              "split_sha256": digest(out / "split-manifest.json"),
              "prompt_sha256": digest(out / "system-prompt.txt"),
              "data_sha256": {s: digest(out / (s + ".jsonl")) for s in ["train", "dev", "test"]}}
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--prompt-source", required=True, type=Path)
    args = parser.parse_args()
    print(json.dumps(build(args.source, args.out, args.prompt_source), ensure_ascii=False))


if __name__ == "__main__":
    main()
