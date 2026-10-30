"""표 표시용 원문 형식 분기와 명시적 필드 계약 검증."""

import json

import pytest

from app.ai.posting_source import DocumentError, adapter_for, field_value, inspect_input, raw_object


def test_structured_source_works_without_html_but_free_text_is_not_a_contract():
    raw = {"employeeTypeName": "정규직"}
    assert inspect_input("", raw, "group:kakao", "https://example.com/job")["type"] == "structured"
    raw["freeTextFlag"] = True
    assert adapter_for("group:kakao", raw) is None
    with pytest.raises(DocumentError):
        inspect_input("", raw, "group:kakao", "https://example.com/job")


def test_image_only_wins_over_structured_metadata_and_excludes_decoration():
    html = '<img src="/logo.png"><img src="/poster.png" width="600" height="1200"><p>채용 안내</p>'
    result = inspect_input(html, {"employeeTypeName": "정규직"}, "group:kakao", "https://example.com/job")
    assert result["type"] == "image" and result["images"] == ["https://example.com/poster.png"]


def test_long_text_with_image_is_html_and_does_not_need_local_model_paragraph_limits():
    html = '<img src="/poster.png">' + '<p>저장된 팀 분석을 읽습니다.</p>' * 1000
    assert inspect_input(html, {}, "test", "https://example.com/job")["type"] == "html"


def test_malformed_image_is_ignored_and_scripts_cannot_supply_body():
    assert inspect_input('<img src="https://[invalid"><p>공개 본문</p>', {}, "test", "https://example.com")["type"] == "html"
    with pytest.raises(DocumentError):
        inspect_input('<script>경력 채용 본문</script><img src="/logo.png">', {}, "test", "https://example.com")


@pytest.mark.parametrize("value", [None, "[]", "not-json", '{"a":"' + "x" * 500_000 + '"}', "[" * 2000],
                         ids=["null", "array", "malformed", "oversized", "too-deep"])
def test_invalid_and_oversized_raw_is_explicitly_rejected(value):
    with pytest.raises(DocumentError):
        raw_object(value)


def test_explicit_fields_keep_source_codes_and_nested_paths():
    raw = raw_object(json.dumps({"@type": "JobPosting", "employmentType": "FULL_TIME",
                                "jobLocation": {"address": {"addressLocality": "서울"}}}))
    assert field_value(raw, "employmentType") == "FULL_TIME"
    assert field_value(raw, "jobLocation.address.addressLocality") == "서울"
    assert field_value(raw, "salary") is None
