"""관찰되지 않은 문항을 0개 정답으로 세지 않는 짝 평가."""

import argparse
import json
import statistics
from collections import Counter
from pathlib import Path

from .contract import normalize


def score_case(reference, prediction):
    if reference.get("review_status") != "source_checked" or reference.get("questions") is None:
        return {"scorable": False, "reason": "REFERENCE_UNOBSERVED"}
    gold = reference["questions"]
    got = (prediction.get("questions") or []) if prediction.get("status") == "observed" else []
    expected = Counter(normalize(q["text"]) for q in gold)
    actual = Counter(normalize(q["text"]) for q in got)
    tp = sum((expected & actual).values())
    missing = sum((expected - actual).values())
    extra = sum((actual - expected).values())
    metadata_correct = 0
    pools = {}
    for q in got:
        pools.setdefault(normalize(q["text"]), []).append(q)
    for q in gold:
        pool = pools.get(normalize(q["text"]), [])
        if pool:
            p = pool.pop(0)
            metadata_correct += all(p.get(k) == q.get(k) for k in ("max_length", "length_unit", "required"))
    return {
        "scorable": True,
        "gold": len(gold),
        "predicted": len(got),
        "matched": tp,
        "missing": missing,
        "extra": extra,
        "metadata_correct": metadata_correct,
        "exact_case": missing == extra == 0
        and metadata_correct == len(gold)
        and prediction.get("status") == "observed",
    }


def summarize(rows):
    valid = [r for r in rows if r["score"].get("scorable")]
    counts = {
        k: sum(r["score"][k] for r in valid)
        for k in ("gold", "predicted", "matched", "missing", "extra", "metadata_correct")
    }
    latency = [r["latency_seconds"] for r in rows if isinstance(r.get("latency_seconds"), (int, float))]
    return {
        "cases": len(rows),
        "scorable_cases": len(valid),
        **counts,
        "precision": counts["matched"] / counts["predicted"] if counts["predicted"] else None,
        "recall": counts["matched"] / counts["gold"] if counts["gold"] else None,
        "exact_cases": sum(r["score"]["exact_case"] for r in valid),
        "median_seconds": statistics.median(latency) if latency else None,
    }


def score_all(references, predictions):
    """결과 파일에서 사라진 실패도 고정 시험의 분모에 남긴다."""

    def index(items):
        result = {}
        for item in items:
            if item["id"] in result:
                raise ValueError("DUPLICATE_CASE_ID")
            result[item["id"]] = item
        return result

    refs, preds = index(references), index(predictions)
    if preds.keys() - refs.keys():
        raise ValueError("UNKNOWN_CASE_ID")
    rows = []
    for case_id, reference in refs.items():
        prediction = preds.get(case_id, {"status": "missing", "questions": []})
        if (
            case_id in preds
            and reference.get("source_sha256")
            and prediction.get("source_sha256") != reference["source_sha256"]
        ):
            raise ValueError("PREDICTION_SOURCE_MISMATCH")
        rows.append(
            {
                "id": case_id,
                "prediction_present": case_id in preds,
                "latency_seconds": prediction.get("latency_seconds"),
                "score": score_case(reference, prediction),
            }
        )
    return {"summary": summarize(rows), "rows": rows}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--predictions", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    a = parser.parse_args()
    refs = (json.loads(line) for line in a.reference.read_text(encoding="utf-8").split("\n") if line.strip())
    predictions = (json.loads(line) for line in a.predictions.read_text(encoding="utf-8").split("\n") if line.strip())
    result = score_all(refs, predictions)
    with a.out.open("x", encoding="utf-8") as stream:
        json.dump(result, stream, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
