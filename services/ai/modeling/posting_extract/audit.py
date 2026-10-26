"""저장된 원출력의 CPU 재검사. 원출력·과거 점수는 수정하지 않는다."""

from .contract import candidate_review_reasons, validate_label


def audit_records(items: list[dict], records: list[dict]) -> dict:
    inputs = {item["id"]: item for item in items}
    ids = [record["id"] for record in records]
    if len(inputs) != len(items) or len(set(ids)) != len(ids) or set(ids) != set(inputs):
        raise ValueError("audit_requires_one_output_per_input")
    results = []
    for record in records:
        result = {"id": record["id"], "strict_valid": False, "usable_candidate": False,
                  "review_reasons": [], "error": None}
        try:
            label = validate_label(record.get("raw", ""), inputs[record["id"]], record.get("finish_reason", "missing"))
            result["strict_valid"] = True
            result["review_reasons"] = candidate_review_reasons(label)
            result["usable_candidate"] = not result["review_reasons"]
        except ValueError as error:
            result["error"] = f"{type(error).__name__}: {str(error)[:3000]}"
        results.append(result)
    return {"count": len(results), "strict_valid": sum(r["strict_valid"] for r in results),
            "usable_candidate": sum(r["usable_candidate"] for r in results), "records": results,
            "inference_performed": False, "training_performed": False, "semantic_accuracy_measured": False}
