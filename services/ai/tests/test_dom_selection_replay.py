import hashlib
import json

import pytest

from modeling.form_agent.selection_replay import paired_rows


@pytest.fixture
def frozen(tmp_path):
    data, output = tmp_path/"data", tmp_path/"output"
    data.mkdir()
    output.mkdir()
    row = {"id": "case-1", "split": "test", "replay_verified": True, "candidates": [{"material_ref": "approved"}]}
    (data/"test.jsonl").write_text(json.dumps(row)+"\n", encoding="utf-8")
    checksum = hashlib.sha256((data/"test.jsonl").read_bytes()).hexdigest()
    (data/"report.json").write_text(json.dumps({"schema": "dom-selection-data.v1", "synthetic_only": True,
        "replay_verified": True, "rows": {"test": 1}, "data_sha256": {"test": checksum}}))
    (output/"manifest.json").write_text(json.dumps({"split": "test", "data_sha256": checksum}))
    (output/"predictions.jsonl").write_text(json.dumps({"id": "case-1", "selected": "approved", "error": None})+"\n")
    return data, output


def test_replay_rejects_unknown_material_and_different_case(frozen):
    data, output = frozen
    assert len(paired_rows(data, output, "test")[0]) == 1
    (output/"predictions.jsonl").write_text(json.dumps({"id": "case-1", "selected": "invented", "error": None})+"\n")
    with pytest.raises(ValueError, match="SELECTION_UNKNOWN"):
        paired_rows(data, output, "test")
    (output/"predictions.jsonl").write_text(json.dumps({"id": "other", "selected": "approved", "error": None})+"\n")
    with pytest.raises(ValueError, match="PREDICTION_ROWS_MISMATCH"):
        paired_rows(data, output, "test")


def test_replay_rejects_prediction_from_another_dataset(frozen):
    data, output = frozen
    (output/"manifest.json").write_text(json.dumps({"split": "test", "data_sha256": "wrong"}))
    with pytest.raises(ValueError, match="PREDICTION_DATA_MISMATCH"):
        paired_rows(data, output, "test")
