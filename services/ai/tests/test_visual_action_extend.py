import json

import pytest

from modeling.question_navigation.public_browser_data import digest, write_json
from modeling.question_navigation.visual_action_extend import extend
from modeling.question_navigation.visual_action_train import load_rows


def dataset(root, episodes):
    root.mkdir()
    counts = {}
    for split in ("train", "dev", "test"):
        rows = []
        for episode in episodes.get(split, []):
            screen = root / (episode + ".png")
            screen.write_bytes(episode.encode())
            rows.append({"id": episode + ":0", "episode": episode, "split": split,
                "messages": [{"role": "user", "content": [{"type": "image", "image": screen.name},
                              {"type": "text", "text": episode}]}], "completion": "action",
                "image_sha256": digest(screen)})
        (root / (split + ".jsonl")).write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
        counts[split] = len(rows)
    write_json(root / "report.json", {"synthetic_only": True, "replay_verified": True, "counts": counts,
        "prompt_sha256": "prompt", "split_sha256": "split",
        "data_sha256": {s: digest(root / (s + ".jsonl")) for s in counts}})
    return root


def test_train_extension_preserves_evaluation_bytes_and_excludes_old_examples(tmp_path):
    base = dataset(tmp_path / "base", {"train": ["old"], "dev": ["dev"], "test": ["test"]})
    extra = dataset(tmp_path / "extra", {"train": ["old", "new"]})
    output = tmp_path / "out"
    report = extend(base, [extra], output)
    assert report["counts"] == {"train": 2, "dev": 1, "test": 1}
    assert report["added_train_examples"] == 1 and report["duplicates_excluded"] == 1
    for split in ("dev", "test"):
        assert (output / (split + ".jsonl")).read_bytes() == (base / (split + ".jsonl")).read_bytes()
        assert load_rows(output, split) == load_rows(base, split)
    assert len(load_rows(output, "train")) == 2
    assert json.loads((output / "case-splits.json").read_text()) == {
        "old": "train", "new": "train", "dev": "dev", "test": "test"}
    assert report["case_splits_sha256"] == digest(output / "case-splits.json")


def test_evaluation_case_cannot_be_renamed_as_train_split(tmp_path):
    base = dataset(tmp_path / "base", {"train": ["old"], "dev": ["dev"], "test": ["test"]})
    extra = dataset(tmp_path / "extra", {"train": ["test"]})
    with pytest.raises(ValueError, match="고정 평가 사례"):
        extend(base, [extra], tmp_path / "out")
    assert not (tmp_path / "out").exists()


def test_addition_cannot_silently_expand_evaluation(tmp_path):
    base = dataset(tmp_path / "base", {"train": ["old"], "dev": ["dev"], "test": ["test"]})
    extra = dataset(tmp_path / "extra", {"train": ["new"], "dev": ["new-dev"]})
    with pytest.raises(ValueError, match="train만"):
        extend(base, [extra], tmp_path / "out")


def test_prior_variants_are_excluded_even_when_not_in_current_training_package(tmp_path):
    base = dataset(tmp_path / "base", {"train": ["old"], "dev": ["dev"], "test": ["test"]})
    prior = dataset(tmp_path / "prior", {"train": ["prior"]})
    extra = dataset(tmp_path / "extra", {"train": ["prior", "new"]})
    report = extend(base, [extra], tmp_path / "out", [prior])
    assert report["added_train_examples"] == 1 and report["duplicates_excluded"] == 1
