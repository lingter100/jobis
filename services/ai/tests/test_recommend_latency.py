"""맞춤 추천 색인 재생성이 요청을 막지 않고, 중앙 분석 값을 다시 읽지 않는지 (EXP-0167)."""
import threading

from app import recommend
from collector import db


def entry(name):
    return {"items": [], "name": name}


def test_changed_list_is_rebuilt_in_background_while_previous_index_answers(monkeypatch):
    release = threading.Event()
    built = []

    class Slow:
        def __init__(self, con, items, search_index, facts=None):
            if built:                      # 두 번째 색인부터 오래 걸린다고 가정
                assert release.wait(5)
            built.append(self)
            self.facts_source = "test"

    monkeypatch.setattr(recommend, "Recommender", Slow)
    closed = []

    class Con:
        def close(self):
            closed.append(True)

    first = recommend.get(entry("a"), None, None, connect=Con)   # 첫 색인은 기다려서 만든다
    second_entry = entry("b")
    got = recommend.get(second_entry, None, None, connect=Con)   # 목록이 바뀜 → 기다리지 않고 직전 색인
    assert got is first and len(built) == 1
    assert recommend.get(second_entry, None, None, connect=Con) is first   # 만드는 중에는 하나만 만든다
    release.set()
    for _ in range(100):
        if second_entry.get("recommend") is not None and not recommend._state["building"]:
            break
        threading.Event().wait(0.05)
    assert recommend.get(second_entry, None, None, connect=Con) is built[1] and closed == [True]


def test_without_connect_builds_synchronously(monkeypatch):
    monkeypatch.setattr(recommend, "Recommender", lambda con, items, idx: object())
    a, b = entry("a"), entry("b")
    assert recommend.get(a, None, None) is not recommend.get(b, None, None)


def test_central_facts_are_reused_until_url_changes(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    for sid in ("1", "2", "3"):
        db.upsert(con, "rallit", sid, f"개발자 {sid}", "가사", f"https://x/{sid}", due="2099-10-30")
    con.commit()
    asked = []

    def central(_con, ids):
        asked.append(sorted(ids))
        return {rid: recommend.compact({"jobs": []}) for rid in ids if rid != 3}, 0   # 3은 중앙에 분석 없음
    monkeypatch.setattr(recommend, "_central_facts", central)
    facts, source = recommend.load_facts(con, [1, 2, 3])
    assert asked == [[1, 2, 3]] and sorted(facts) == [1, 2] and source == "central_mysql"
    facts, source = recommend.load_facts(con, [1, 2, 3])
    assert asked == [[1, 2, 3]] and sorted(facts) == [1, 2] and source == "central_mysql:cached(3)"
    con.execute("UPDATE postings SET url='https://x/2-moved' WHERE id=2")   # 주소가 바뀐 공고는 다시 읽는다
    con.commit()
    recommend.load_facts(con, [1, 2, 3])
    assert asked[-1] == [2]


def test_partial_failure_does_not_remember_missing_as_no_analysis(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = db.connect()
    db.upsert(con, "rallit", "1", "개발자", "가사", "https://x/1", due="2099-10-30")
    con.commit()
    calls = []

    def central(_con, ids):
        calls.append(list(ids))
        return {}, 1                                                         # 한 묶음 실패
    monkeypatch.setattr(recommend, "_central_facts", central)
    recommend.load_facts(con, [1])
    recommend.load_facts(con, [1])
    assert calls == [[1], [1]]                                               # 실패한 묶음은 다음에 다시 읽는다


def test_central_facts_survive_restart_through_file(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(recommend, "PERSIST", True)
    con = db.connect()
    db.upsert(con, "rallit", "1", "개발자", "가사", "https://x/1", due="2099-10-30")
    con.commit()
    asked = []

    def central(_con, ids):
        asked.append(list(ids))
        return {1: recommend.compact({"jobs": []})}, 0
    monkeypatch.setattr(recommend, "_central_facts", central)
    recommend.load_facts(con, [1])
    assert (tmp_path / recommend.CACHE_FILE_NAME).exists()
    recommend.reset_caches()                       # 배포로 AI가 다시 시작된 상황
    facts, source = recommend.load_facts(con, [1])
    assert asked == [[1]] and list(facts) == [1] and source.endswith("cached(1)")


def test_vector_ranking_waits_for_nothing_while_model_loads_in_background(monkeypatch):
    from app import semantic

    engine = object.__new__(recommend.Recommender)
    engine.vec_rows = [0, 1]
    engine.matrix = None
    monkeypatch.setattr(semantic, "_model", None)
    monkeypatch.setattr(semantic, "BACKGROUND_LOAD", True)        # 서버 시작 직후 모델 로딩 중
    monkeypatch.setattr(semantic, "embed", lambda texts: (_ for _ in ()).throw(AssertionError("모델을 기다리면 안 된다")))
    assert engine.vector("병원", {0, 1}) == []                     # 의미 유사도 순위만 빠지고 바로 돌아온다
    assert semantic.available() is False
    monkeypatch.setattr(semantic, "BACKGROUND_LOAD", False)
    assert semantic.available() is True                            # 백그라운드 로딩이 없으면(시험·도구) 기존처럼 바로 부른다
