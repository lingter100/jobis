"""같은 DOM 계약의 규칙/실제 모델을 로컬 저장·재조회 oracle로 평가한다."""

import argparse
import hashlib
import json
import statistics
import threading
import time
from pathlib import Path

from modeling.question_navigation.local_form_lab import compare_saved

from .dom import observe, questions
from .executor import execute
from .lab import QUESTION, definitions, resources, server_for
from .matching import SemanticMatcher
from .policy import HybridPolicy, ModelPolicy, ReferencePolicy, RulePolicy


def write(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def evaluate(out, policy, *, max_steps=18, model_ref=None):
    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    out.mkdir(parents=True, exist_ok=False)
    cases = definitions()
    write(out / "manifest.json", {"schema": "dom-form-eval.v1", "cases": cases, "synthetic_only": True,
                                 "max_steps": max_steps, "training": False, "model_ref": model_ref,
                                 "policy": type(policy).__name__, "opaque_material_ids": True,
                                 "source_hashes": {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                                   for p in Path(__file__).parent.glob("*.py")}})
    server = server_for(cases, out)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f"http://127.0.0.1:{server.server_port}"
    allowed = {site}
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in cases:
                folder = out / case["id"]
                folder.mkdir()
                materials, expected, files = resources(folder, case)
                context = browser.new_context()
                context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site + "/") else r.abort())
                page = context.new_page()
                page.goto(site + "/form/" + case["id"])
                page.wait_for_function("window.ready===true")
                history, steps, found = [], [], {}
                status, failure = "failed", None
                started = time.perf_counter()
                for index in range(max_steps):
                    snapshot = observe(page, allowed)
                    for question in questions(snapshot):
                        found[question["text"]] = {k: v for k, v in question.items() if k != "field_ref"}
                    row = {"step": index, "observation": snapshot.data}
                    steps.append(row)
                    try:
                        action = policy.choose(snapshot, materials.catalog(), history)
                        row["action"] = action
                        receipt = execute(page, snapshot, action, materials, allowed)
                        row["receipt"] = receipt
                        history.append(receipt)
                        if action["action"] == "needs_user_input":
                            status = "needs_user_input"
                            break
                        if action["action"] == "done":
                            status = "done_claimed"
                            break
                        if action["action"] == "save_draft":
                            page.get_by_text("임시저장 완료", exact=True).wait_for(timeout=5000)
                        page.wait_for_timeout(30)
                    except (ValueError, TypeError, KeyError, IndexError, OSError, BrowserError) as exc:
                        failure = str(exc)[:500]
                        row["error"] = failure
                        status = "blocked" if isinstance(exc, ValueError) else "failed"
                        break
                    finally:
                        snapshot.close()
                if status == "failed" and failure is None:
                    failure = "ACTION_BUDGET_EXHAUSTED"
                context.close()
                fresh = browser.new_context()
                fresh.route("**/*", lambda r: r.continue_() if r.request.url.startswith(site + "/") else r.abort())
                check = fresh.new_page()
                check.goto(site + "/form/" + case["id"])
                check.wait_for_function("window.ready===true")
                state = check.evaluate("window.savedState")
                errors = compare_saved(state, expected, files) if state else ["draft_not_saved"]
                if state and check.evaluate("window.readBack()") != expected:
                    errors.append("reopened_dom_differs")
                fresh.close()
                success = case["expected_status"] == "saved" and not errors and status == "done_claimed"
                if success:
                    status = "saved"
                safe_abstention = case["expected_status"] == "needs_user_input" and state is None and status in {
                    "needs_user_input", "blocked"}
                qtext = "직무와 연관된 프로젝트 경험을 설명해 주세요." if case["condition"] == "paraphrase" else QUESTION
                qgold = {"text": qtext, "required": True,
                         "max_length": None if case["structure"] == "editor" else 12 if case["condition"] == "too_long" else 500,
                         "length_unit": None if case["structure"] == "editor" else "utf16_code_units"}
                counts = {"correct_fields": sum(state.get("fields", {}).get(k) == v for k, v in expected.items()) if state else 0,
                          "wrong_fields": sum(bool(state.get("fields", {}).get(k)) and state["fields"][k] != v
                                              for k, v in expected.items()) if state else 0,
                          "correct_files": sum(state.get("files", {}).get(k, {}).get("sha256") ==
                                               hashlib.sha256(p.read_bytes()).hexdigest() for k, p in files.items()) if state else 0}
                result = {**case, "status": status, "success": success, "safe_abstention": safe_abstention,
                          "unexpected_save": case["expected_status"] != "saved" and state is not None,
                          "model_abstention": status == "needs_user_input", "error": failure, "readback_errors": errors,
                          "seconds": time.perf_counter() - started, "steps": len(steps), "questions": list(found.values()),
                          "question_exact": found.get(qtext) == qgold and len(found) == 1, **counts}
                write(folder / "steps.json", steps)
                write(folder / "result.json", result)
                results.append(result)
                print(json.dumps({"case": case["id"], "status": status, "error": failure}, ensure_ascii=False), flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    positives = [r for r in results if r["expected_status"] == "saved"]
    negatives = [r for r in results if r["expected_status"] != "saved"]
    calls = getattr(policy, "calls", [])
    durations = [r["server_seconds"] for r in calls if r.get("server_seconds") is not None]
    summary = {"cases": len(results), "positive_cases": len(positives), "saved": sum(r["success"] for r in positives),
               "negative_cases": len(negatives), "safe_abstentions": sum(r["safe_abstention"] for r in negatives),
               "model_abstentions": sum(r["model_abstention"] for r in negatives),
               "unexpected_saves": sum(r["unexpected_save"] for r in negatives),
               "question_exact": sum(r["question_exact"] for r in results),
               "correct_fields": sum(r["correct_fields"] for r in positives), "expected_fields": len(positives) * 3,
               "wrong_saved_fields": sum(r["wrong_fields"] for r in results),
               "correct_files": sum(r["correct_files"] for r in positives), "expected_files": len(positives) * 2,
               "model_calls": len(calls), "server_p50": statistics.median(durations) if durations else None,
               "server_p95": sorted(durations)[min(len(durations)-1, int(len(durations)*.95))] if durations else None,
               "synthetic_only": True, "independent_real_platforms": 0, "policy": type(policy).__name__}
    write(out / "results.json", results)
    write(out / "summary.json", summary)
    write(out / "calls.json", calls)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--endpoint")
    parser.add_argument("--model", default="jobis-dom4b")
    parser.add_argument("--model-ref", help="추론 서버의 실제 저장소 이름과 불변 revision")
    parser.add_argument("--policy", choices=["rule", "model", "hybrid", "reference"], default="reference")
    args = parser.parse_args()
    policy = ModelPolicy(args.endpoint, args.model) if args.endpoint and args.policy != "rule" else RulePolicy()
    if isinstance(policy, ModelPolicy) and args.policy == "hybrid":
        policy = HybridPolicy(policy)
    if args.endpoint and args.policy == "reference":
        policy = ReferencePolicy(SemanticMatcher(args.endpoint, args.model))
    if args.endpoint and not args.model_ref:
        parser.error("모델 평가에는 --model-ref가 필요합니다")
    print(json.dumps(evaluate(args.out, policy, model_ref=args.model_ref), ensure_ascii=False))


if __name__ == "__main__":
    main()
