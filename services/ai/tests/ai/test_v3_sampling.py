"""실자료를 복사하지 않은 v3 추가 실행 설정 계약 회귀."""

import copy

import pytest
from conftest import NOW, refresh

from app.ai.posting_intake import adapt_v3


def test_extra_sampling_preserved_and_bound_to_receipt(case):
    case[0]["sampling"].update(repetition_penalty=1.1, top_p=0.8, banned_whitespace_tokens=12)
    refresh(case)
    before = copy.deepcopy(case)
    result = adapt_v3(*case, now=NOW)
    assert result["outcome"] == "ok"
    assert result["audit"]["record"]["sampling"] == before[0]["sampling"]
    assert case == before
    case[0]["sampling"]["banned_whitespace_tokens"] = 13
    result = adapt_v3(*case, now=NOW)
    assert result["outcome"] == "failed"
    assert "PROVENANCE_MISMATCH" in {x["code"] for x in result["issues"]}


def test_missing_receipt_stays_review_with_extra_sampling(case):
    case[0]["sampling"].update(repetition_penalty=1.0, banned_whitespace_tokens=12)
    result = adapt_v3(case[0], case[1], None, now=NOW)
    assert result["outcome"] == "needs_review"
    assert "PROVENANCE_INCOMPLETE" in {x["code"] for x in result["issues"]}


@pytest.mark.parametrize("key,value", [
    ("temperature", True), ("temperature", -1), ("temperature", 3),
    ("max_tokens", True), ("max_tokens", 0), ("max_tokens", 2.5),
    ("repetition_penalty", 0), ("repetition_penalty", False),
    ("top_p", 0), ("top_p", 1.1), ("top_p", "0.9"),
    ("banned_whitespace_tokens", -1), ("banned_whitespace_tokens", 1025),
    ("banned_whitespace_tokens", True), ("unconfirmed_option", 1),
])
def test_invalid_or_unknown_sampling_is_rejected(case, key, value):
    case[0]["sampling"][key] = value
    result = adapt_v3(case[0], case[1], None, now=NOW)
    assert result["outcome"] == "failed"
    assert result["payload"] is None
