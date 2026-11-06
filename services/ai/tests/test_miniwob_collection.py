import pytest

from modeling.question_navigation.miniwob_collection import targets_from_query


def test_public_task_targets_come_from_visible_query_only():
    assert targets_from_query("enter-text", 'Enter "Example" into the text field and press Submit.') == "Example"
    assert targets_from_query("click-checkboxes", "Select one, two and click Submit.") == ["one", "two"]
    assert targets_from_query("click-checkboxes", "Select nothing and click Submit.") == []
    assert targets_from_query("click-tab", "Click on Tab #2.") == "Tab #2"
    assert targets_from_query("choose-date", "Select 03/04/2016 as the date and hit submit.").day == 4
    with pytest.raises(ValueError):
        targets_from_query("enter-text", "New unknown instruction")


def test_changed_layout_requires_new_parser_instead_of_guessing():
    with pytest.raises(ValueError):
        targets_from_query("click-tab", "Click on Tab #20.")
    with pytest.raises(ValueError):
        targets_from_query("choose-date", "Select 99/99/2016 as the date and hit submit.")
