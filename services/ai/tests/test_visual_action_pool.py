import json

import pytest

from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_pool import build
from modeling.question_navigation.visual_action_train import load_rows


def source_at(path, *, reverse=False):
    path.mkdir()
    counts = {}
    for split in ("train", "dev", "test"):
        screen = path / (split + ".png")
        screen.write_bytes((path.name + split).encode())
        episode = ("test" if split == "train" else "train") if reverse and split != "dev" else split
        row = {"id": episode + ":0", "episode": episode, "split": split, "image_sha256": digest(screen),
               "messages": [{"content": [{"type": "image", "image": screen.name}]}]}
        rows = [row, {**row, "id": episode + ":1"}]
        (path / (split + ".jsonl")).write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
        counts[split] = 2
    write_json(path / "report.json", {"synthetic_only": True, "replay_verified": True,
                                     "prompt_sha256": "fixed", "split_sha256": "fixed", "counts": counts,
                                     "data_sha256": {s: digest(path / (s + ".jsonl")) for s in counts}})
    return path


def test_full_cases_remain_split_and_selection_is_independent_of_input_order(tmp_path):
    a, b = source_at(tmp_path / "batch-a"), source_at(tmp_path / "batch-b")
    one, two = build([a, b], tmp_path / "out1"), build([b, a], tmp_path / "out2")
    assert one["selected"] == two["selected"]
    assert one["data_sha256"] == two["data_sha256"]
    assert one["counts"] == {"train": 2, "dev": 2, "test": 2}
    rows = load_rows(tmp_path / "out1", "train")
    assert rows[0]["episode"] == "train" and "::" in rows[0]["id"]
    assert [row["source_id"] for row in rows] == ["train:0", "train:1"]
    assert len({row["source_batch"] for row in rows}) == 1


def test_original_case_cannot_move_split_by_renaming_batch(tmp_path):
    a, b = source_at(tmp_path / "batch-a"), source_at(tmp_path / "batch-b", reverse=True)
    with pytest.raises(ValueError, match="분할 누출"):
        build([a, b], tmp_path / "out")
    assert not (tmp_path / "out").exists()


def test_modified_source_cannot_be_certified_by_pool(tmp_path):
    source = source_at(tmp_path / "source")
    (source / "train.png").write_bytes(b"changed")
    with pytest.raises(ValueError, match="화면 경로/해시"):
        build([source], tmp_path / "out")
    assert not (tmp_path / "out").exists()
