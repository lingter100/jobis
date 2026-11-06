import asyncio
import hashlib
import json

import pytest

from app.ai import material_match_router
from app.ai.material_selection_protocol import messages, validate_selection
from modeling.form_agent.product_evaluate import convert, evaluate
from modeling.form_agent.product_probes import scenarios
from modeling.form_agent.product_training import converted


def source():
    field = {"kind": "text", "label": "연락 이메일", "required": True, "max_length": 100, "accept": ""}
    candidates = [{"material_ref": ref, "kind": "profile", "label": label, "question": None,
                   "characters": 10, "utf16_units": 10, "boolean": None, "media_type": None, "application": "app"}
                  for ref, label in [("original-phone", "휴대폰"), ("original-email", "이메일")]]
    value = messages(field, candidates)
    return {"id": "source-case", "family": "email", "condition": "match", "split": "train",
            "field": field, "candidates": candidates, "gold": "original-email", "messages": value,
            "input_sha256": hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()}


def test_order_conversion_preserves_material_identity_and_never_synthesizes_answer():
    row = source(); original = json.dumps(row, ensure_ascii=False)
    for order in [[0, 1], [1, 0]]:
        result = converted(row, order)
        chosen = validate_selection(json.loads(result["completion"]), result["candidates"])
        assert next(c for c in result["candidates"] if c["material_ref"] == chosen)["label"] == "이메일"
        assert result["field"]["kind"] == "input"
        assert result["source_input_sha256"] == row["input_sha256"]
        assert all("text" not in c and c["application"] == "selected" for c in result["candidates"])
    assert json.dumps(row, ensure_ascii=False) == original


def test_no_candidate_is_not_a_model_call_and_missing_gold_is_not_silently_abstained():
    row = source()
    with pytest.raises(ValueError, match="GOLD_REFERENCE_INVALID"):
        convert({**row, "gold": "unknown-material"})
    assert convert({**row, "candidates": [], "gold": None})["payload"] is None
    assert converted({**row, "candidates": [], "gold": None}, []) is None
    result = converted({**row, "gold": None}, [1, 0])
    assert validate_selection(json.loads(result["completion"]), result["candidates"]) is None


def test_probe_permutations_keep_gold_identity_and_same_file_purpose():
    for name, kind, label, condition, gold, candidates in scenarios():
        seen = []
        for offset in range(3):
            shuffled = candidates[offset:]+candidates[:offset]
            result = convert({"id": name, "family": name, "condition": condition, "gold": gold,
                "candidates": shuffled, "field": {"kind": kind, "label": label, "required": True,
                    "max_length": None, "accept": "application/pdf" if kind == "file" else ""}})
            chosen = next((i for i, c in enumerate(result["payload"]["items"][0]["candidates"]) if c["material_ref"] == result["gold"]), None)
            assert chosen is None if gold is None else shuffled[chosen]["material_ref"] == gold
            if chosen is not None: seen.append(chosen)
        if gold is not None: assert sorted(seen) == [0, 1, 2]
        if kind == "file": assert len({c["purpose"] for c in candidates}) == 1


@pytest.mark.parametrize("no_candidates", [False, True])
def test_evaluation_counts_model_requests_separately_from_decisions(tmp_path, monkeypatch, no_candidates):
    for key in ("FORM_OBSERVATION_TOKEN", "MATERIAL_MATCH_ENABLED", "MATERIAL_MATCH_ENDPOINT",
                "MATERIAL_MATCH_MODEL", "MATERIAL_MATCH_MODEL_REF", "MATERIAL_MATCH_POLICY"):
        monkeypatch.setenv(key, "previous-test-value")
    async def choose(_client, _endpoint, _model, item, requests):
        requests.count += 1
        return next(c.material_ref for c in item.candidates if c.label == "이메일")
    monkeypatch.setattr(material_match_router, "select", choose)
    row = source()
    empty = convert({**row, "id": "empty", "candidates": [], "gold": None})
    rows = [empty] if no_candidates else [convert(row), empty]
    data = tmp_path/"data"; data.mkdir()
    raw = "".join(json.dumps(r, ensure_ascii=False)+"\n" for r in rows).encode()
    (data/"cases.jsonl").write_bytes(raw)
    (data/"manifest.json").write_text(json.dumps({"schema": "product-material-eval.v1", "cases": len(rows),
        "cases_sha256": hashlib.sha256(raw).hexdigest()}), encoding="utf-8")
    result = asyncio.run(evaluate(data, tmp_path/"result", "http://127.0.0.1:8893/v1", "synthetic", "order_consensus"))
    assert result["correct"] == len(rows) and result["no_candidate_cases"] == 1
    assert result["model_decisions"] == (0 if no_candidates else 1)
    assert result["inference_requests"] == (0 if no_candidates else 2)
    assert result["browser_actions"] == 0 and result["policy"] == "order_consensus"
    if no_candidates: assert result["p50_seconds"] is None and result["p95_seconds"] is None
