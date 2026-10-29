import base64
import copy

from modeling.question_navigation.local_form_lab import cases, compare_saved, normalized_state, presentation_css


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
