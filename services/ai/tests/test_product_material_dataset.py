import hashlib
import json

import pytest

from app.ai.material_selection_protocol import messages, validate_selection
from modeling.form_agent.product_evaluate import convert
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
