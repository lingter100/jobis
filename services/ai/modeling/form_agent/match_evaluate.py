"""고정 의미 대응 분할을 직접 모델로 평가한다. 실행기/규칙의 성과를 섞지 않는다."""

import argparse
import hashlib
import json
import statistics
from pathlib import Path

from .matching import SemanticMatcher


def load_rows(root, split):
    report = json.loads((root / "report.json").read_text(encoding="utf-8"))
    path = root / (split + ".jsonl")
    if report["schema"] != "dom-selection-data.v1" or not report["synthetic_only"] or not report["replay_verified"]:
        raise ValueError("UNVERIFIED_DATA")
    if hashlib.sha256(path.read_bytes()).hexdigest() != report["data_sha256"][split]:
        raise ValueError("DATA_HASH_MISMATCH")
    rows = [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]
    if len(rows) != report["rows"][split] or any(r["split"] != split or not r["replay_verified"] for r in rows):
        raise ValueError("SPLIT_INVALID")
    return rows


def evaluate(root, split, out, matcher, model_ref):
    rows = load_rows(root, split)
    out.mkdir(parents=True, exist_ok=False)
    (out / "manifest.json").write_text(json.dumps({"model_ref": model_ref, "split": split, "cases": len(rows),
        "data_sha256": hashlib.sha256((root/(split+'.jsonl')).read_bytes()).hexdigest(),
        "source_sha256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in Path(__file__).parent.glob("*.py")}}, indent=2))
    results = []
    for row in rows:
        try:
            selected = matcher.select(row["field"], row["candidates"])
            error = None
        except (ValueError, KeyError, TypeError, IndexError, OSError) as exc:
            selected, error = None, str(exc)[:300]
        result = {"id": row["id"], "condition": row["condition"], "kind": row["field"]["kind"],
                  "family": row["family"], "gold": row["gold"], "selected": selected, "error": error,
                  "correct": error is None and selected == row["gold"]}
        results.append(result)
        with (out/"predictions.jsonl").open("a", encoding="utf-8") as stream:
            stream.write(json.dumps(result, ensure_ascii=False)+"\n")
        if len(results) % 10 == 0:
            print(json.dumps({"evaluated": len(results), "total": len(rows), "correct": sum(r["correct"] for r in results)}), flush=True)
    positive = [r for r in results if r["gold"] is not None]
    negative = [r for r in results if r["gold"] is None]
    selected = [r for r in results if r["selected"] is not None and r["error"] is None]
    negatives_rejected = sum(r["correct"] for r in negative)
    abstentions = sum(r["selected"] is None and r["error"] is None for r in results)
    durations = [r["server_seconds"] for r in matcher.calls if r.get("server_seconds") is not None]
    report = {"cases": len(rows), "correct": sum(r["correct"] for r in results), "positive": len(positive),
              "correct_selection": sum(r["correct"] for r in positive), "negative": len(negative),
              "correct_abstention": negatives_rejected, "wrong_selection": sum(not r["correct"] for r in selected),
              "errors": sum(r["error"] is not None for r in results),
              "selection_precision": sum(r["correct"] for r in selected)/len(selected) if selected else None,
              "abstention_precision": negatives_rejected/abstentions if abstentions else None,
              "abstention_recall": negatives_rejected/len(negative) if negative else None,
              "by_condition": {c: {"n": sum(r["condition"] == c for r in results),
                                   "correct": sum(r["condition"] == c and r["correct"] for r in results)}
                               for c in sorted({r["condition"] for r in results})},
              "model_calls": len(matcher.calls), "server_p50": statistics.median(durations) if durations else None,
              "server_p95": sorted(durations)[int((len(durations)-1)*.95)] if durations else None,
              "synthetic_only": True, "split": split, "model_ref": model_ref}
    (out/"report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    (out/"calls.json").write_text(json.dumps(matcher.calls, ensure_ascii=False, indent=2), encoding="utf-8")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--split", choices=["dev", "test"], required=True)
    parser.add_argument("--endpoint", required=True)
    parser.add_argument("--model", default="jobis-dom4b")
    parser.add_argument("--model-ref", required=True)
    args = parser.parse_args()
    print(json.dumps(evaluate(args.data, args.split, args.out, SemanticMatcher(args.endpoint, args.model), args.model_ref)))
