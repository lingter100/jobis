"""v3.7 후처리의 고용24 등록일시 판별 합성 회귀 (EXP-0153). 실제 모델 출력은 쓰지 않는다."""

import importlib
from pathlib import Path

import pytest


@pytest.fixture
def v37(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parents[2] / "notebooks/posting_extract"))
    return importlib.import_module("extract_v37")


TABLE = "구인인증번호 표\n채용공고 등록일시 2026.10.13 16:25:37\n인증기관 고용센터"


def test_registered_value_matches(v37):
    assert v37._is_registered("2026.10.13 16:25:37", TABLE)
    assert v37._is_registered("2026.10.1316:25:37", TABLE)  # 모델이 공백을 빼고 옮긴 경우
    assert v37._is_registered("2026.10.13 16:25:37", "채용공고 등록일시 : 2026.10.13 16:25:37")


def test_other_dates_are_kept(v37):
    assert not v37._is_registered("2026.10.20(월) 10:00", TABLE)
    assert not v37._is_registered("2026.10.13 16:25:37", "접수기간 2026.10.13 16:25:37 ~ 2026.10.31")
    assert not v37._is_registered("2026.10.13", "채용공고 등록일시 2026.10.12 09:00:00\n접수 시작 2026.10.13")
    assert not v37._is_registered("", TABLE)
