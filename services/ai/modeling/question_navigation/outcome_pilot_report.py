"""원본 예측을 변경하지 않고 형식 일치와 과제 내용 지표를 분리하는 CPU 감사."""

import argparse
import hashlib
import json
from pathlib import Path

from modeling.question_navigation.outcome_pilot import percentile, score, strict_json, summarize


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def audit_score(row, raw):
    result = score(row, raw)
    gold = strict_json(row["messages"][-1]["content"])
    if row["task"] == "field_mapping":
        result["core_fields_match"] = all(result[k] for k in ["field_match", "material_match", "decision_match"])
        result["extra_keys_only"] = result["core_fields_match"] and not result["exact"]
        return result
    result.update(
        positive_bundle=bool(gold["questions"]),
        empty_gold=not gold["questions"],
        unexpected_empty=False,
        correct_empty=False,
        exact_without_ids=False,
    )
    try:
        pred = strict_json(raw)
        if not isinstance(pred.get("questions"), list) or any(not isinstance(q, dict) for q in pred["questions"]):
            return result
        result["unexpected_empty"] = bool(gold["questions"]) and not pred["questions"]
        result["correct_empty"] = not gold["questions"] and not pred["questions"] and pred.get("status") == gold["status"]
        # ID 이외에는 원문·순서·추가 키·메타데이터를 그대로 비교한다.
        def without_ids(value):
            return {**value, "questions": [{k: v for k, v in q.items() if k != "id"} for q in value["questions"]]}

        result["exact_without_ids"] = canonical(without_ids(pred)) == canonical(without_ids(gold))
    except (ValueError, TypeError, KeyError):
        pass
    return result


def report(rows, predictions):
    gold = {r["id"]: r for r in rows}
    ids = [p["id"] for p in predictions]
    if len(gold) != len(rows) or len(set(ids)) != len(ids) or set(ids) != set(gold):
        raise ValueError("PREDICTION_ID_SET_MISMATCH")
    enriched = []
    for pred in predictions:
        row = gold[pred["id"]]
        if pred["split"] != row["split"]:
            raise ValueError("PREDICTION_SPLIT_MISMATCH")
        enriched.append({**pred, "score": audit_score(row, pred["raw"])})
    summary = summarize(enriched)
    for task, values in summary["tasks"].items():
        selected = [p for p in enriched if p["score"]["task"] == task]
        values.update(
            latency_p50_s=percentile([p["seconds"] for p in selected], 0.5),
            latency_p95_s=percentile([p["seconds"] for p in selected], 0.95),
            generation_budget_hits=sum(p["generated_tokens"] >= 2048 for p in selected),
        )
    return summary


def read_rows(path):
    return [json.loads(line) for line in path.read_text("utf-8").splitlines()]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--run", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    result = {"report_version": "outcome-pilot-audit.v1", "contract_id_mismatches": {}, "summaries": {}, "hashes": {}}
    for split in ["train", "dev", "test"]:
        rows = read_rows(args.data / f"{split}.jsonl")
        mismatches = []
        for row in rows:
            if row["task"] == "questions":
                qs = strict_json(row["messages"][-1]["content"])["questions"]
                if [q["id"] for q in qs] != [f"q{i + 1}" for i in range(len(qs))]:
                    mismatches.append(row["id"])
        result["contract_id_mismatches"][split] = mismatches
        if split == "train":
            continue
        for phase in ["base", "lora"]:
            path = args.run / f"{phase}-{split}.jsonl"
            result["hashes"][path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
            result["summaries"][f"{phase}-{split}"] = report(rows, read_rows(path))
    with args.out.open("x", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
