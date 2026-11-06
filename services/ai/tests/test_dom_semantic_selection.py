import hashlib
import json

import pytest

from modeling.form_agent.match_evaluate import load_rows
from modeling.form_agent.matching import NONE, eligible_candidates, messages, selection_schema, validate_selection
from modeling.form_agent.selection_dataset import definitions, resources
from modeling.form_agent.topics import topics
from modeling.question_navigation.local_form_lab import write_synthetic_files


@pytest.mark.parametrize("bad", [{}, {"material_ref": "invented"}, {"material_ref": None},
                                 {"material_ref": NONE, "code": "submit"}, {"material_ref": ["x"]}])
def test_untrusted_selection_fails_closed(bad):
    with pytest.raises(ValueError):
        validate_selection(bad, [{"material_ref": "m-1"}])


def test_single_enum_has_explicit_none_and_all_candidates():
    candidates = [{"material_ref": "m-2"}, {"material_ref": "m-1"}]
    assert selection_schema(candidates)["properties"]["material_ref"]["enum"] == [NONE, "m-2", "m-1"]
    assert validate_selection({"material_ref": NONE}, candidates) is None
    assert validate_selection({"material_ref": "m-1"}, candidates) == "m-1"
    with pytest.raises(ValueError):
        selection_schema([{"material_ref": NONE}])


def test_length_uses_utf16_and_file_type_is_deterministic():
    candidates = [{"material_ref": "short", "kind": "answer", "characters": 1, "utf16_units": 2},
                  {"material_ref": "file", "kind": "file", "media_type": "application/pdf"}]
    assert eligible_candidates({"kind": "textarea", "max_length": 1}, candidates) == []
    assert eligible_candidates({"kind": "file", "accept": "image/jpeg"}, candidates) == []
    assert eligible_candidates({"kind": "file", "accept": "application/pdf"}, candidates) == candidates[1:]


def test_families_and_structures_are_disjoint_by_split():
    cases = definitions()
    assert {split: sum(r["split"] == split for r in cases) for split in ("train", "dev", "test")} == {
        "train": 400, "dev": 80, "test": 80}
    families = [{r["topic"]["key"] for r in cases if r["split"] == split} for split in ("train", "dev", "test")]
    assert all(not a & b for i, a in enumerate(families) for b in families[i+1:])
    structures = [{r["structure"] for r in cases if r["split"] == split} for split in ("train", "dev", "test")]
    assert all(not a & b for i, a in enumerate(structures) for b in structures[i+1:])


def test_gold_is_schema_derived_and_heldout_topics_not_in_train_candidates(tmp_path):
    write_synthetic_files(tmp_path, True)
    heldout = {t["label"] for t in topics() if t["split"] != "train"}
    for case in definitions():
        store, gold = resources(tmp_path, case)
        catalog = store.catalog()
        if case["split"] == "train":
            assert not {c["label"] for c in catalog} & heldout
        assert (gold is not None) == (case["condition"] in {"match", "injection"})
        assert all(case["topic"]["key"] not in c["material_ref"] for c in catalog)
        if gold:
            assert store.verify(gold).label == case["topic"]["label"]
        assert "gold" not in json.dumps(messages({"label": case["label"]}, catalog))


def test_different_attachments_have_different_bytes(tmp_path):
    write_synthetic_files(tmp_path, True)
    case = next(c for c in definitions() if c["topic"]["key"] == "transcript" and c["condition"] == "match")
    store, _ = resources(tmp_path, case)
    hashes = [m.sha256 for m in store.values.values()]
    assert len(set(hashes)) == len(hashes)


def test_dataset_loader_rejects_changed_data(tmp_path):
    path = tmp_path / "dev.jsonl"
    path.write_text(json.dumps({"split": "dev", "replay_verified": True})+"\n", encoding="utf-8")
    report = {"schema": "dom-selection-data.v1", "synthetic_only": True, "replay_verified": True,
              "rows": {"dev": 1}, "data_sha256": {"dev": hashlib.sha256(path.read_bytes()).hexdigest()}}
    (tmp_path / "report.json").write_text(json.dumps(report))
    assert len(load_rows(tmp_path, "dev")) == 1
    path.write_text("tampered")
    with pytest.raises(ValueError, match="DATA_HASH_MISMATCH"):
        load_rows(tmp_path, "dev")
