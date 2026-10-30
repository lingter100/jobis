"""고정 모델 출력으로 합성 브라우저를 실행한다. 의미 정답과 원문 보존을 따로 채점한다."""

import argparse
import hashlib
import json
import threading
from pathlib import Path

from modeling.question_navigation.local_form_lab import write_synthetic_files

from .dom import observe
from .executor import execute
from .lab import server_for
from .match_evaluate import load_rows
from .matching import NONE, eligible_candidates, messages, validate_selection
from .policy import proposal
from .selection_dataset import definitions, digest, render, resources


def paired_rows(data, predictions, split):
    rows = load_rows(data, split)
    manifest = json.loads((predictions / "manifest.json").read_text(encoding="utf-8"))
    if manifest["split"] != split or manifest["data_sha256"] != hashlib.sha256((data/(split+".jsonl")).read_bytes()).hexdigest():
        raise ValueError("PREDICTION_DATA_MISMATCH")
    outputs = [json.loads(line) for line in (predictions/"predictions.jsonl").read_text(encoding="utf-8").splitlines()]
    if len(outputs) != len(rows) or [r["id"] for r in outputs] != [r["id"] for r in rows]:
        raise ValueError("PREDICTION_ROWS_MISMATCH")
    for row, output in zip(rows, outputs, strict=True):
        if output["error"] is None:
            validate_selection({"material_ref": NONE if output["selected"] is None else output["selected"]}, row["candidates"])
    return list(zip(rows, outputs, strict=True)), manifest


def replay(data, predictions, split, out):
    from playwright.sync_api import sync_playwright

    pairs, manifest = paired_rows(data, predictions, split)
    out.mkdir(parents=True, exist_ok=False)
    assets = out/"assets"
    assets.mkdir()
    write_synthetic_files(assets, True)
    cases = {c["id"]: c for c in definitions()}
    server = server_for(list(cases.values()), out, renderer=render)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_port}"
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            context = browser.new_context()
            context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site+"/") else r.abort())
            page = context.new_page()
            for row, output in pairs:
                case = cases[row["id"]]
                materials, gold = resources(assets, case)
                if gold != row["gold"]:
                    raise ValueError("REPLAY_GOLD_CHANGED")
                page.goto(site+"/form/"+case["id"])
                page.wait_for_function("window.ready===true")
                snapshot = observe(page, {site})
                field = next(r for r in snapshot.data["elements"] if r["kind"] != "button")
                public = {k:v for k,v in field.items() if k not in {"ref", "frame"}}
                if digest(messages(public, eligible_candidates(field, materials.catalog()))) != row["input_sha256"]:
                    raise ValueError("REPLAY_OBSERVATION_CHANGED")
                selected, error = output["selected"], output["error"]
                try:
                    if error is None and selected is not None:
                        operation = "upload" if field["kind"] == "file" else "fill"
                        execute(page, snapshot, proposal(snapshot, operation, field["ref"], selected), materials, {site})
                        snapshot.close()
                        snapshot = observe(page, {site})
                        button = next(r for r in snapshot.data["elements"] if r.get("allowed_action") == "save_draft")
                        execute(page, snapshot, proposal(snapshot, "save_draft", button["ref"]), materials, {site})
                        page.get_by_text("임시저장 완료", exact=True).wait_for()
                    else:
                        execute(page, snapshot, proposal(snapshot, "needs_user_input"), materials, {site})
                except (ValueError, RuntimeError) as exc:
                    error = str(exc)[:200]
                finally:
                    snapshot.close()
                fresh = browser.new_context()
                fresh.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site+"/") else r.abort())
                check = fresh.new_page()
                check.goto(site+"/form/"+case["id"])
                check.wait_for_function("window.ready===true")
                saved = check.evaluate("window.saved")
                exact = False
                if error is None and selected is not None and saved is not None:
                    original = materials.verify(selected)
                    exact = (saved["files"]["value"]["sha256"] == original.sha256 if original.kind == "file"
                             else saved["fields"]["value"] == original.value == check.evaluate("window.readValue()"))
                fresh.close()
                correct = error is None and ((gold is None and saved is None and selected is None)
                                              or (gold is not None and selected == gold and exact))
                results.append({"id": row["id"], "kind": field["kind"], "gold": gold, "selected": selected,
                                "saved": saved is not None, "exact_selected_material": exact, "correct": correct,
                                "wrong_saved_material": saved is not None and selected != gold, "error": error})
                with (out/"results.jsonl").open("a", encoding="utf-8") as stream:
                    stream.write(json.dumps(results[-1], ensure_ascii=False)+"\n")
                if len(results) % 20 == 0:
                    print(json.dumps({"replayed":len(results), "total":len(pairs)}), flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    report = {"cases": len(results), "correct_outcome": sum(r["correct"] for r in results),
              "correct_positive_saved": sum(r["correct"] and r["gold"] is not None for r in results),
              "correct_negative_unsaved": sum(r["correct"] and r["gold"] is None for r in results),
              "saved": sum(r["saved"] for r in results), "wrong_saved_material": sum(r["wrong_saved_material"] for r in results),
              "exact_selected_material": sum(r["exact_selected_material"] for r in results),
              "errors": sum(r["error"] is not None for r in results), "synthetic_only": True,
              "new_model_calls": 0, "split": split, "model_ref": manifest["model_ref"],
              "prediction_sha256": hashlib.sha256((predictions/"predictions.jsonl").read_bytes()).hexdigest(),
              "data_sha256": manifest["data_sha256"],
              "source_sha256": {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in Path(__file__).parent.glob("*.py")}}
    (out/"report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--predictions", type=Path, required=True)
    parser.add_argument("--split", choices=["dev", "test"], required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(replay(args.data, args.predictions, args.split, args.out)))
