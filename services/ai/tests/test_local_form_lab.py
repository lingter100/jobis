import base64
import copy

import pytest

from modeling.question_navigation.local_form_lab import (
    attachment_paths,
    cases,
    compare_saved,
    normalized_state,
    presentation_css,
    run,
    training_presentation_css,
    write_synthetic_files,
)


def test_template_split_is_preserved_for_all_variants():
    definitions = cases(4)
    assert len(definitions) == 32
    for family in {x["family"] for x in definitions}:
        assert len({x["split"] for x in definitions if x["family"] == family}) == 1
    assert {x["family"] for x in definitions if x["split"] == "test"} == {"archive"}


def test_presentation_variants_are_reproducible_and_contain_no_external_resource():
    first = presentation_css("contact-000", 2714)
    assert first == presentation_css("contact-000", 2714)
    assert first != presentation_css("contact-001", 2714)
    assert "url" not in first and "http" not in first


def test_saved_files_are_verified_from_bytes_not_claimed_hash(tmp_path):
    file = tmp_path / "synthetic.txt"
    file.write_bytes(b"synthetic test")
    expected = {"name": "synthetic"}
    state = normalized_state({"fields": expected, "rows": 1, "files": {
        "document": {"name": file.name, "data": base64.b64encode(file.read_bytes()).decode(), "sha256": "forged"}}})
    assert compare_saved(state, expected, {"document": file}) == []
    altered = copy.deepcopy(state)
    altered["files"]["document"]["sha256"] = "forged"
    assert compare_saved(altered, expected, {"document": file}) == ["file_bytes_differ:document"]
    altered = copy.deepcopy(state)
    altered["fields"]["name"] = "wrong"
    assert compare_saved(altered, expected, {"document": file}) == ["fields_differ"]


def test_binary_attachments_are_readable_files_and_exactly_verified(tmp_path):
    from PIL import Image
    from pypdf import PdfReader

    names = write_synthetic_files(tmp_path, True)
    paths = attachment_paths(tmp_path, {"file_names": names, "provided_files": ["photo", "document"]})
    with Image.open(paths["photo"]) as photo:
        assert photo.format == "JPEG" and photo.size == (120, 160)
        photo.verify()
    assert len(PdfReader(paths["document"]).pages) == 1
    state = normalized_state({"fields": {}, "files": {key: {"name": path.name,
        "data": base64.b64encode(path.read_bytes()).decode()} for key, path in paths.items()}})
    assert compare_saved(state, {}, paths) == []
    paths["document"].write_bytes(b"changed PDF")
    assert compare_saved(state, {}, paths) == ["file_bytes_differ:document"]


def test_attachment_paths_cannot_escape_source(tmp_path):
    with pytest.raises(ValueError, match="경로 이탈"):
        attachment_paths(tmp_path, {"provided_files": ["photo"], "file_names": {"photo": "../private.jpg"}})


@pytest.mark.parametrize("profile", ["columns", "long-form"])
def test_new_layouts_cannot_modify_evaluation_or_run_without_seed(tmp_path, profile):
    with pytest.raises(ValueError, match="train 전용"):
        run(tmp_path / "evaluation", 1, 2740, layout_profile=profile)
    with pytest.raises(ValueError, match="layout seed"):
        run(tmp_path / "no-seed", 1, training_only=True, layout_profile=profile)
    assert not (tmp_path / "evaluation").exists() and not (tmp_path / "no-seed").exists()


def test_standard_presentation_remains_identical_for_original_evaluation():
    for case in cases(4):
        assert training_presentation_css(case["id"], 2714, "standard") == presentation_css(case["id"], 2714)
    for profile in ("columns", "long-form"):
        css = training_presentation_css("contact-000", 2740, profile)
        assert css == training_presentation_css("contact-000", 2740, profile)
        assert css != presentation_css("contact-000", 2740)
        assert "url(" not in css and "http" not in css
