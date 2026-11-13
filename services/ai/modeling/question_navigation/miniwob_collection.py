"""고정 MiniWoB 소스에서 공개 합성 조작을 수집한다. 채용 지원/영구 저장 과제가 아니다."""

from __future__ import annotations

import argparse
import functools
import json
import re
import threading
from collections import Counter
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from modeling.question_navigation.public_browser_data import digest, write_json

REVISION = "33c3b4ddef8c6eb67c57a29663d844b1eda7e614"
TASKS = {"enter-text": "train", "click-checkboxes": "train", "click-option": "train",
         "click-tab": "dev", "choose-date": "test"}


def targets_from_query(task: str, query: str):
    if task == "enter-text":
        match = re.fullmatch(r'Enter "(.+)" into the text field and press Submit\.', query)
        if match:
            return match.group(1)
    elif task in {"click-checkboxes", "click-option"}:
        match = re.fullmatch(r"Select (.+) and click Submit\.", query)
        if match:
            return [] if match.group(1) == "nothing" else match.group(1).split(", ")
    elif task == "click-tab":
        match = re.fullmatch(r"Click on Tab #(\d)\.", query)
        if match:
            return "Tab #" + match.group(1)
    elif task == "choose-date":
        match = re.fullmatch(r"Select (.+) as the date and hit submit\.", query)
        if match:
            return datetime.strptime(match.group(1), "%m/%d/%Y")
    raise ValueError("지원하지 않는 관찰 지시문")


def collect(source: Path, out: Path, seeds: int, seed_start: int = 0, training_only: bool = False) -> dict:
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    if not 1 <= seeds <= 100 or not 0 <= seed_start <= 1000000:
        raise ValueError("과제별1~100개 seed와0~1000000의 시작값만 허용")
    seed_values = range(seed_start, seed_start + seeds)
    selected_tasks = {task: split for task, split in TASKS.items() if not training_only or split == "train"}
    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    if manifest["revision"] != REVISION:
        raise ValueError("검토한 소스 revision 불일치")
    for file in manifest["files"]:
        path = (source / file["path"]).resolve()
        if not path.is_relative_to(source.resolve()) or digest(path) != file["sha256"]:
            raise ValueError("공개 소스 해시/경로 불일치")
    out.mkdir(parents=True, exist_ok=False)
    (out / "LICENSE-source.txt").write_bytes((source / "LICENSE").read_bytes())
    write_json(out / "split-manifest.json", {"tasks": TASKS, "selected_tasks": selected_tasks,
                                           "seeds": list(seed_values), "revision": REVISION})

    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(source / "miniwob/html")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    outcomes, counts = [], Counter()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for task, split in selected_tasks.items():
                for seed in seed_values:
                    folder = out / f"{task}-{seed:03d}"
                    folder.mkdir()
                    ctx = browser.new_context(viewport={"width": 1200, "height": 900})
                    ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
                    page = ctx.new_page()
                    records, history = [], []
                    try:
                        page.goto(origin + "/miniwob/" + task + ".html")
                        # 표시 확대와 타이머만 변경한다. 지시문/정답/점수 함수를 변경하지 않는다.
                        page.add_style_tag(content="body{zoom:3}#reward-display{display:none!important}")
                        page.evaluate("seed=>{Math.seedrandom(seed);core.EPISODE_MAX_TIME=120000;core.startEpisodeReal();}", str(seed))
                        query = page.locator("#query").inner_text()
                        target = targets_from_query(task, query)

                        def step(locator, operation="click", value=None, *, records=records, folder=folder,
                                 page=page, task=task, seed=seed, split=split, query=query, history=history):
                            index = len(records)
                            path = folder / f"{index:03d}-before.png"
                            page.screenshot(path=str(path))
                            box = locator.bounding_box()
                            if not box:
                                raise ValueError("보이지 않는 대상")
                            coordinate = [(box["x"] + box["width"] / 2) / 1.2,
                                          (box["y"] + box["height"] / 2) / .9]
                            if not all(0 <= c <= 1000 for c in coordinate):
                                raise ValueError("화면 밖 대상")
                            record = {"task": task, "seed": seed, "split": split, "step": index,
                                      "origin": "scripted_public_synthetic_task", "input": {"goal": query,
                                       "screenshot": path.name, "screenshot_sha256": digest(path),
                                       "observation": page.locator("body").aria_snapshot(), "history": list(history)},
                                      "target": {"operation": operation, "coordinate": coordinate, "value": value}}
                            if operation == "fill":
                                locator.fill(value)
                                if locator.input_value() != value:
                                    raise ValueError("입력값 재조회 불일치")
                            else:
                                locator.click()
                            page.wait_for_timeout(40)
                            record["after_observation"] = page.locator("body").aria_snapshot()
                            records.append(record)
                            history.append(record["target"])

                        if task == "enter-text":
                            step(page.locator("#tt"), "fill", target)
                            step(page.locator("#subbtn"))
                        elif task in {"click-checkboxes", "click-option"}:
                            for label in target:
                                step(page.get_by_label(label, exact=True))
                            step(page.locator("#subbtn"))
                        elif task == "click-tab":
                            step(page.get_by_role("tab", name=target, exact=True))
                        else:
                            step(page.locator("#datepicker"))
                            for _ in range(12):
                                month = page.locator(".ui-datepicker-month").inner_text()
                                year = page.locator(".ui-datepicker-year").inner_text()
                                current = datetime.strptime(month + " " + year, "%B %Y")
                                diff = (target.year - current.year) * 12 + target.month - current.month
                                if diff == 0:
                                    break
                                step(page.locator(".ui-datepicker-next" if diff > 0 else ".ui-datepicker-prev"))
                            else:
                                raise ValueError("달력 이동 예산 초과")
                            step(page.locator(".ui-datepicker-calendar").get_by_role("link", name=str(target.day), exact=True))
                            if page.locator("#datepicker").input_value() != target.strftime("%m/%d/%Y"):
                                raise ValueError("달력 선택 값 불일치")
                            step(page.locator("#subbtn"))
                        score = page.evaluate("({done:WOB_DONE_GLOBAL,raw:WOB_RAW_REWARD_GLOBAL,reason:WOB_REWARD_REASON})")
                        success = score["done"] and score["raw"] == 1
                        if success:
                            for record in records:
                                record["verification"] = "native_reward_1_and_completed"
                                record["training_status"] = "model_contract_pending"
                            counts[split] += len(records)
                        outcomes.append({"task": task, "seed": seed, "split": split, "success": success,
                                         "score": score, "actions": len(records)})
                    except (ValueError, OSError, PlaywrightError) as exc:
                        outcomes.append({"task": task, "seed": seed, "split": split, "success": False,
                                         "error": type(exc).__name__ + ": " + str(exc), "actions": len(records)})
                        page.screenshot(path=str(folder / "failure.png"))
                    finally:
                        write_json(folder / "steps.json", records)
                        ctx.close()
                        write_json(out / "progress.json", outcomes)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    report = {"episodes": len(outcomes), "verified_episodes": sum(x["success"] for x in outcomes),
              "verified_actions": sum(counts.values()), "counts": dict(counts), "source_revision": REVISION,
              "source_manifest_sha256": digest(source / "manifest.json"), "results": outcomes,
              "model_runs": 0, "training_ready": 0, "persistent_save_verified": False,
              "synthetic_only": True, "official_benchmark_score": False,
              "seed_start": seed_start, "seed_count": seeds,
              "training_only": training_only, "selected_tasks": list(selected_tasks),
              "modifications": ["body zoom3", "reward HUD hidden", "time budget120s", "headless Playwright"]}
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--seeds", type=int, default=20)
    parser.add_argument("--seed-start", type=int, default=0, help="기존 seed와 겹치지 않는 후속 묶음의 시작값")
    parser.add_argument("--training-only", action="store_true", help="기존 dev/test를 늘리거나 이동하지 않고 train 과제만 수집")
    args = parser.parse_args()
    report = collect(args.source, args.out, args.seeds, args.seed_start, args.training_only)
    print(json.dumps({k: v for k, v in report.items() if k != "results"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
