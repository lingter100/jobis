"""공개 합성 행동을 자료 참조 계약으로 변환하고 로컬 브라우저에서 재실행한다."""

from __future__ import annotations

import argparse
import functools
import hashlib
import json
import math
import shutil
import threading
import time
from collections import Counter
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from modeling.question_navigation.miniwob_collection import REVISION, TASKS, targets_from_query
from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_dataset import tool_text
from modeling.question_navigation.visual_action_pilot import apply_material, official_prompt


def convert(record: dict) -> dict:
    target = record["target"]
    coords = target["coordinate"]
    if len(coords) != 2 or not all(type(v) in (int, float) and math.isfinite(v) and 0 <= v <= 1000 for v in coords):
        raise ValueError("화면 밖/유효하지 않은 좌표")
    coords = [round(v, 3) for v in coords]
    if target["operation"] == "fill":
        if record["task"] != "enter-text" or target["value"] != targets_from_query("enter-text", record["input"]["goal"]):
            raise ValueError("공개 지시문과 입력 원문 불일치")
        return {"name": "material_input", "arguments": {"reference": "public.text", "coordinate": coords}}
    if target["operation"] != "click" or target.get("value") is not None:
        raise ValueError("변환 대상이 아닌 행동")
    return {"name": "computer_use", "arguments": {"action": "left_click", "coordinate": coords}}


def read_batch(batch: Path) -> list[dict]:
    report = json.loads((batch / "report.json").read_text(encoding="utf-8"))
    if report["source_revision"] != REVISION or not report["synthetic_only"]:
        raise ValueError("검토한 공개 합성 자료가 아님")
    episodes = []
    seen = set()
    for result in report["results"]:
        task, seed = result["task"], result["seed"]
        if task not in TASKS or type(seed) is not int or not 0 <= seed <= 1000000:
            raise ValueError("공개 과제/seed 불일치")
        identity = f"{task}-{seed:03d}"
        if identity in seen:
            raise ValueError("중복 원래 시연")
        seen.add(identity)
        if not result["success"]:
            continue
        if result["split"] != TASKS[task] or result["score"]["raw"] != 1 or not result["score"]["done"]:
            raise ValueError("원래 분할/완료 증거 불일치")
        folder = batch / identity
        rows = json.loads((folder / "steps.json").read_text(encoding="utf-8"))
        if not rows or len(rows) != result["actions"]:
            raise ValueError("원래 행동 수 불일치")
        history = []
        names = set()
        for index, row in enumerate(rows):
            if (row["task"], row["seed"], row["split"], row["step"]) != (task, seed, TASKS[task], index):
                raise ValueError("행동 순서/분할 불일치")
            if row["verification"] != "native_reward_1_and_completed" or row["input"]["history"] != history:
                raise ValueError("행동 이력/검증 불일치")
            name = row["input"]["screenshot"]
            image = (folder / name).resolve()
            if Path(name).name != name or name in names or not image.is_relative_to(folder.resolve()):
                raise ValueError("화면 경로/중복 불일치")
            names.add(name)
            if digest(image) != row["input"]["screenshot_sha256"]:
                raise ValueError("원본 화면 해시 불일치")
            convert(row)
            history.append(row["target"])
        episodes.append({"id": identity, "task": task, "seed": seed, "split": TASKS[task],
                         "rows": rows, "source_steps_sha256": digest(folder / "steps.json")})
    return episodes


def fingerprint(row: dict) -> str:
    copy = json.loads(json.dumps(row["messages"]))
    for msg in copy:
        if isinstance(msg["content"], list):
            for part in msg["content"]:
                if part["type"] == "image":
                    part["image"] = row["image_sha256"]
    return hashlib.sha256(json.dumps([copy, row["completion"]], ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def build(source: Path, batches: list[Path], out: Path, prompt_source: Path) -> dict:
    from playwright.sync_api import Error as PlaywrightError
    from playwright.sync_api import sync_playwright

    manifest = json.loads((source / "manifest.json").read_text(encoding="utf-8"))
    if manifest["revision"] != REVISION:
        raise ValueError("공개 소스 revision 불일치")
    for entry in manifest["files"]:
        path = (source / entry["path"]).resolve()
        if not path.is_relative_to(source.resolve()) or digest(path) != entry["sha256"]:
            raise ValueError("공개 소스 경로/해시 불일치")
    source_hash = digest(source / "manifest.json")
    for batch in batches:
        if json.loads((batch / "report.json").read_text(encoding="utf-8"))["source_manifest_sha256"] != source_hash:
            raise ValueError("수집 당시와 재실행 소스 해시 불일치")
    episodes = [episode for batch in batches for episode in read_batch(batch)]
    if not episodes or len({e["id"] for e in episodes}) != len(episodes):
        raise ValueError("빈 자료/겹치는 원래 시연")
    out.mkdir(parents=True, exist_ok=False)
    shutil.copyfile(source / "LICENSE", out / "LICENSE-source.txt")
    system = official_prompt(prompt_source, material_mode=True)
    (out / "system-prompt.txt").write_text(system, encoding="utf-8")
    write_json(out / "split-manifest.json", {"tasks": TASKS, "episodes": {e["id"]: e["split"] for e in episodes}})

    class QuietHandler(SimpleHTTPRequestHandler):
        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(QuietHandler, directory=str(source / "miniwob/html")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    origin = f"http://127.0.0.1:{server.server_port}"
    exported, outcomes, observation_waits = [], [], []
    seen, duplicates = {}, []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for episode in episodes:
                ctx = browser.new_context(viewport={"width": 1200, "height": 900})
                ctx.route("**/*", lambda r: r.continue_() if r.request.url.startswith(origin + "/") else r.abort())
                page = ctx.new_page()
                emitted = []
                try:
                    page.goto(origin + "/miniwob/" + episode["task"] + ".html")
                    page.add_style_tag(content="body{zoom:3}#reward-display{display:none!important}")
                    page.evaluate("seed=>{Math.seedrandom(seed);core.EPISODE_MAX_TIME=120000;core.startEpisodeReal();}", str(episode["seed"]))
                    goal = page.locator("#query").inner_text()
                    values = {"public.text": targets_from_query("enter-text", goal)} if episode["task"] == "enter-text" else {}
                    instruction = "This is an offline synthetic task. Its Submit button only completes this local task. " + goal
                    if values:
                        instruction += " Use material_input with reference public.text for the exact text requested above."
                    conversation = [{"role": "system", "content": system}]
                    for index, record in enumerate(episode["rows"]):
                        if record["input"]["goal"] != goal or page.locator("body").aria_snapshot() != record["input"]["observation"]:
                            raise ValueError("재실행 직전 관찰/목표 불일치")
                        action = convert(record)
                        image = Path("images") / episode["id"] / f"{index:03d}.png"
                        (out / image).parent.mkdir(parents=True, exist_ok=True)
                        page.screenshot(path=str(out / image))
                        for message in conversation:
                            if isinstance(message["content"], list):
                                message["content"] = [p for p in message["content"] if p["type"] != "image"]
                        conversation.append({"role": "user", "content": [{"type": "image", "image": image.as_posix()},
                            {"type": "text", "text": instruction if index == 0 else "Here is the next screenshot. Think about what to do next."}]})
                        emitted.append({"id": f"miniwob:{episode['id']}:{index}", "episode": "miniwob:" + episode["id"],
                            "split": episode["split"], "origin": "replayed_public_synthetic_material_policy",
                            "messages": json.loads(json.dumps(conversation)), "completion": tool_text(action),
                            "image_sha256": digest(out / image), "source_step_sha256": episode["source_steps_sha256"],
                            "source_image_sha256": record["input"]["screenshot_sha256"]})
                        if action["name"] == "material_input":
                            apply_material(page, action["arguments"], values, {})
                        else:
                            x, y = action["arguments"]["coordinate"]
                            page.mouse.click(x * 1.2, y * .9)
                        page.wait_for_timeout(40)
                        after = page.locator("body").aria_snapshot()
                        if after != record["after_observation"] and page.evaluate("WOB_DONE_GLOBAL"):
                            # 완료 뒤 달력 fade-out만 최대1초 기다린다. 새 행동/모델 피드백은 없다.
                            immediate = after
                            started = time.monotonic()
                            while after != record["after_observation"] and time.monotonic() - started < 1:
                                page.wait_for_timeout(50)
                                after = page.locator("body").aria_snapshot()
                            observation_waits.append({"episode": episode["id"], "step": index,
                                "seconds": time.monotonic() - started, "matched": after == record["after_observation"],
                                "immediate_sha256": hashlib.sha256(immediate.encode()).hexdigest(),
                                "final_sha256": hashlib.sha256(after.encode()).hexdigest()})
                        if after != record["after_observation"]:
                            folder = out / "mismatches"
                            folder.mkdir(exist_ok=True)
                            write_json(folder / f"{episode['id']}-{index:03d}.json",
                                       {"expected": record["after_observation"], "actual": after})
                            raise ValueError("재실행 직후 관찰 불일치")
                        conversation.append({"role": "assistant", "content": tool_text(action)})
                    score = page.evaluate("({done:WOB_DONE_GLOBAL,raw:WOB_RAW_REWARD_GLOBAL})")
                    if not score["done"] or score["raw"] != 1:
                        raise ValueError("공개 과제 원래 완료 채점 실패")
                    for row in emitted:
                        key = fingerprint(row)
                        if key in seen:
                            prior = seen[key]
                            if row["split"] != prior["split"]:
                                raise ValueError("동일 모델 예제의 분할 누출")
                            duplicates.append({"id": row["id"], "duplicate_of": prior["id"], "sha256": key})
                        else:
                            seen[key] = row
                            exported.append(row)
                    outcomes.append({"episode": episode["id"], "split": episode["split"], "verified": True,
                                     "replayed_actions": len(emitted), "native_score": score})
                except (ValueError, OSError, PlaywrightError) as exc:
                    # 실패 시연은 학습으로 내보내지 않고 중간 화면과 원인을 남긴다.
                    failed = {r["id"] for r in emitted}
                    exported[:] = [r for r in exported if r["id"] not in failed]
                    seen = {k: r for k, r in seen.items() if r["id"] not in failed}
                    outcomes.append({"episode": episode["id"], "split": episode["split"], "verified": False,
                                     "error": type(exc).__name__ + ": " + str(exc)})
                finally:
                    ctx.close()
                    write_json(out / "progress.json", outcomes)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    for split in ("train", "dev", "test"):
        with (out / (split + ".jsonl")).open("w", encoding="utf-8", newline="\n") as handle:
            for row in exported:
                if row["split"] == split:
                    handle.write(json.dumps(row, ensure_ascii=False) + "\n")
    write_json(out / "duplicate-exclusions.json", duplicates)
    write_json(out / "terminal-observation-waits.json", observation_waits)
    report = {"schema_version": "visual-action-training.v1", "synthetic_only": True, "replay_verified": True,
        "source_revision": REVISION, "source_manifest_sha256": digest(source / "manifest.json"),
        "source_reports": [{"batch": b.name, "sha256": digest(b / "report.json")} for b in batches],
        "episodes": len(episodes), "verified_episodes": sum(r["verified"] for r in outcomes),
        "results": outcomes, "examples": len(exported), "duplicates_excluded": len(duplicates),
        "terminal_observation_waits": len(observation_waits), "terminal_observation_timeout_seconds": 1,
        "counts": dict(Counter(r["split"] for r in exported)), "independent_real_platforms": 0,
        "persistent_save_verified": False, "model_runs": 0, "official_benchmark_score": False,
        "prompt_sha256": digest(out / "system-prompt.txt"), "split_sha256": digest(out / "split-manifest.json"),
        "data_sha256": {s: digest(out / (s + ".jsonl")) for s in ("train", "dev", "test")}}
    write_json(out / "report.json", report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--batch", type=Path, action="append", required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--prompt-source", type=Path, required=True)
    args = parser.parse_args()
    report = build(args.source, args.batch, args.out, args.prompt_source)
    print(json.dumps({k: v for k, v in report.items() if k != "results"}, ensure_ascii=False))


if __name__ == "__main__":
    main()
