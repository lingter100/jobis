import json
import zipfile

import pytest

from modeling.question_navigation.autonomous_prepare import prepare, training_package
from modeling.question_navigation.public_browser_data import digest, write_json


def fixture_data(root):
    hashes = {}
    for split in ("train", "dev", "test"):
        screen = root / (split + ".png")
        screen.write_bytes(split.encode())
        row = {"episode": split + "-case", "split": split, "image_sha256": digest(screen),
               "messages": [{"content": [{"type": "image", "image": screen.name}]}]}
        path = root / (split + ".jsonl")
        path.write_text(json.dumps(row) + "\n", encoding="utf-8")
        hashes[split] = digest(path)
    write_json(root / "report.json", {"synthetic_only": True, "replay_verified": True, "data_sha256": hashes})


def test_package_excludes_test_records_and_screens_and_preserves_existing_output(tmp_path):
    fixture_data(tmp_path)
    output = tmp_path / "input.zip"
    report = training_package(tmp_path, output)
    with zipfile.ZipFile(output) as archive:
        assert set(archive.namelist()) == {"data/report.json", "data/train.jsonl", "data/dev.jsonl",
                                          "data/train.png", "data/dev.png"}
    assert not report["test_included"] and report["sha256"] == digest(output)
    with pytest.raises(FileExistsError):
        training_package(tmp_path, output)


def test_package_rejects_changed_screen_before_creating_archive(tmp_path):
    fixture_data(tmp_path)
    (tmp_path / "train.png").write_bytes(b"changed")
    with pytest.raises(ValueError, match="해시"):
        training_package(tmp_path, tmp_path / "bad.zip")
    assert not (tmp_path / "bad.zip").exists()


def test_training_only_collection_requires_fixed_evaluation_before_creating_output(tmp_path):
    with pytest.raises(ValueError, match="baseline 필요"):
        prepare(tmp_path / "out", tmp_path / "prompt.py", training_only=True)
    assert not (tmp_path / "out").exists()
