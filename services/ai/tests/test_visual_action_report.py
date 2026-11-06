import pytest

from modeling.question_navigation.visual_action_report import percentile


def test_failed_request_timings_are_not_dropped_from_percentile():
    assert percentile([1., 2., 3., 20.], .5) == 2.5
    assert percentile([1., 2., 3., 20.], .95) == pytest.approx(17.45)
    assert percentile([], .5) is None
