"""모든 시험 공통: 모듈 수준 추천 캐시가 시험 사이에 섞이지 않게 비운다 (EXP-0167)."""
import pytest

from app import recommend, semantic


@pytest.fixture(autouse=True)
def _reset_recommend_caches(monkeypatch):
    monkeypatch.setattr(recommend, "PERSIST", False)   # 시험이 실제 데이터 폴더에 캐시 파일을 쓰지 않게
    monkeypatch.setattr(semantic, "BACKGROUND_LOAD", False)   # 앱 시작(_warm)이 켠 값이 다른 시험에 남지 않게
    recommend.reset_caches()
    yield
    recommend.reset_caches()
