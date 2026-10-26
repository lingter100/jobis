"""외부에서 채점한 문서별 판단을 집계한다. 값/문항을 정답과 비교하는 채점기는 아니다."""

from collections import Counter
from math import ceil, sqrt

from .acceptance_contract import CORE_FIELDS, Assessment


def ratio(correct: int, total: int) -> dict:
    """Wilson 95% 구간은 독립 Bernoulli 가정의 참고치이며 그룹 bootstrap을 대신하지 않는다."""
    if not total:
        return {"numerator": correct, "denominator": total, "value": None, "wilson95": None}
    p, z = correct / total, 1.959963984540054
    divisor = 1 + z * z / total
    center = (p + z * z / (2 * total)) / divisor
    radius = z * sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / divisor
    return {
        "numerator": correct,
        "denominator": total,
        "value": p,
        "wilson95": [max(0.0, center - radius), min(1.0, center + radius)],
    }


def _aggregate(assigned, results):
    fields = Counter()
    outcomes = Counter()
    tp = fp = questions = constraints = constraint_correct = evidence_valid = evidence_total = 0
    critical = critical_unknown = readable = validated = 0
    no_questions = no_questions_correct = 0
    for doc in assigned:
        row = results.get(doc.document_id)
        outcomes[row.outcome if row else "missing"] += 1
        questions += doc.expected_questions
        constraints += doc.expected_constraints
        readable += doc.readable_eligible
        no_questions += doc.expected_questions == 0
        if row:
            fp += row.question_fp
            critical += row.critical_errors or 0
        # 실패/잘림/누락을 분모에서 빼지 않고 성공 결과만 정답 분자에 넣는다.
        if row and row.outcome == "ok":
            no_questions_correct += doc.expected_questions == 0 and row.question_fp == 0
            fields.update(row.fields_correct)
            tp += row.question_tp
            constraint_correct += row.constraints_correct
            evidence_valid += row.evidence_valid
            evidence_total += row.evidence_total
            critical_unknown += row.critical_errors is None
            validated += bool(doc.readable_eligible and row.validated)
    field_rates = {field: ratio(fields[field], len(assigned)) for field in CORE_FIELDS}
    return {
        "assigned": len(assigned),
        "outcomes": dict(outcomes),
        "fields": field_rates,
        "field_macro_exact_match": sum(fields.values()) / (len(assigned) * len(CORE_FIELDS)) if assigned else None,
        "question_precision": ratio(tp, tp + fp),
        "question_recall": ratio(tp, questions),
        "questions": {"tp": tp, "fp": fp, "fn": questions - tp},
        "confirmed_no_questions_accuracy": ratio(no_questions_correct, no_questions),
        "explicit_constraints": ratio(constraint_correct, constraints),
        "structural_evidence": ratio(evidence_valid, evidence_total),
        "critical_errors": critical,
        "critical_unreviewed_candidates": critical_unknown,
        "validated_readable": ratio(validated, readable),
        "end_to_end_success": ratio(outcomes["ok"], len(assigned)),
    }


def summarize(assessment: Assessment) -> dict:
    results = {row.document_id: row for row in assessment.results}
    total = _aggregate(assessment.assigned, results)
    slices = {}
    for dimension in ("source_family", "audience"):
        values = sorted({getattr(doc, dimension) for doc in assessment.assigned})
        slices[dimension] = {
            value: _aggregate([d for d in assessment.assigned if getattr(d, dimension) == value], results)
            for value in values
        }
    strata = sorted({value for doc in assessment.assigned for value in doc.strata})
    slices["stratum"] = {
        value: _aggregate([d for d in assessment.assigned if value in d.strata], results) for value in strata
    }
    runtime = None
    if assessment.runtime:
        measured = assessment.runtime
        seconds = measured.document_seconds
        complete = seconds is not None and set(seconds) == {d.document_id for d in assessment.assigned}
        values = sorted(seconds.values()) if complete and seconds else []
        runtime = {
            **measured.model_dump(exclude={"document_seconds"}),
            "timed_documents": len(seconds) if seconds is not None else 0,
            "all_assigned_timed": complete and bool(values),
            "p50_seconds": values[ceil(len(values) * 0.50) - 1] if values else None,
            "p95_seconds": values[ceil(len(values) * 0.95) - 1] if values else None,
            "assigned_documents_per_minute": len(assessment.assigned) * 60 / measured.wall_seconds,
            "successful_documents_per_minute": total["outcomes"].get("ok", 0) * 60 / measured.wall_seconds,
        }
    return {
        "overall": total,
        "slices": slices,
        "group_count": len({d.group_id for d in assessment.assigned}),
        "runtime": runtime,
    }
