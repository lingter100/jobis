"""생산자 raw/후처리 label을 별도로 검사하는 소비 경계."""

import pytest

from app.ai.v3_payload import InvalidOutput, parse_raw_json, validate_label


def test_raw_and_processed_evidence_shapes_are_not_interchangeable(case):
    raw = parse_raw_json(case[0]["raw"])
    validate_label(raw, raw=True)
    validate_label(case[0]["label"])
    with pytest.raises(InvalidOutput):
        validate_label(raw)
    with pytest.raises(InvalidOutput):
        validate_label(case[0]["label"], raw=True)


@pytest.mark.parametrize("raw", ['{"same": 1, "same": 2}', '{"value": NaN}', '{"value": Infinity}'])
def test_json_cannot_hide_duplicate_or_nonfinite_fields(raw):
    with pytest.raises(InvalidOutput):
        parse_raw_json(raw)
