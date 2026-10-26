"""공유 MySQL 올리기·내려받기 시험. 실제 공유 DB에 시험용 이름의 표를 만들고 끝나면 지운다.

.env에 COLLECTOR_MYSQL_HOST가 없으면 건너뛴다.
"""
import sqlite3
import uuid

import pytest

from collector import db, details, shared_db
from collector.config import load_env

pytestmark = pytest.mark.skipif(not load_env().get("COLLECTOR_MYSQL_HOST"), reason="공유 MySQL 접속 정보 없음")


@pytest.fixture
def remote():
    con = shared_db.connect_remote()
    prefix = f"ztest_{uuid.uuid4().hex[:8]}_"
    yield con, prefix
    cur = con.cursor()
    cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE %s",
                (prefix.replace("_", "\\_") + "%",))
    for (name,) in cur.fetchall():
        cur.execute(f"DROP TABLE `{name}`")
    con.commit()
    con.close()


def _writer(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "writer.db")
    con = details.connect()
    db.upsert(con, "work24", "A1", "백엔드 개발자", "가나다", "https://a/1", due="2099-12-01")
    db.upsert(con, "group:sk", "b-2", "데이터 엔지니어", "SK그룹", "https://b/2", due="2099-11-01")
    details.save(con, 1, "ok", "<p>본문 1</p>")
    con.execute("CREATE TABLE posting_groups (posting_id INTEGER PRIMARY KEY, group_id INTEGER)")
    con.execute("CREATE INDEX ix_pg_group ON posting_groups(group_id)")
    con.executemany("INSERT INTO posting_groups VALUES(?,?)", [(1, 1), (2, 2)])
    con.commit()
    return con


def _reader(tmp_path):
    return sqlite3.connect(tmp_path / "reader.db")


def _rows(con, sql):
    return sorted(con.execute(sql).fetchall())


def test_publish_then_pull_gives_same_data(tmp_path, monkeypatch, remote):
    rcon, prefix = remote
    w = _writer(tmp_path, monkeypatch)
    first = shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    assert first["upserted"] > 0

    r = _reader(tmp_path)
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    for sql in ("SELECT id, source, source_id, title, due_date FROM postings",
                "SELECT posting_id, status, html FROM posting_details", "SELECT * FROM posting_groups"):
        assert _rows(r, sql) == _rows(w, sql)
    assert r.execute("SELECT name FROM sqlite_master WHERE type='index' AND name='ix_pg_group'").fetchone()

    # 바뀐 행만 다시 올라가고, 지운 행은 받는 쪽에서도 지워진다
    assert shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)["upserted"] == 0
    db.upsert(w, "work24", "A1", "백엔드 개발자", "가나다", "https://a/1", due="2099-12-31")
    w.execute("DELETE FROM posting_groups WHERE posting_id = 2")
    w.commit()
    second = shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    assert second["deleted"] == 1
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    assert r.execute("SELECT due_date FROM postings WHERE id = 1").fetchone()[0] == "20991231"
    assert _rows(r, "SELECT * FROM posting_groups") == [(1, 1)]


def test_pulled_db_refuses_publish_and_writer_refuses_pull(tmp_path, monkeypatch, remote):
    rcon, prefix = remote
    w = _writer(tmp_path, monkeypatch)
    shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    with pytest.raises(RuntimeError):
        shared_db.pull(w, rcon, prefix=prefix, log=lambda *_: None)
    r = _reader(tmp_path)
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    with pytest.raises(RuntimeError):
        shared_db.publish(r, rcon, prefix=prefix, log=lambda *_: None)


def test_first_pull_replaces_old_local_rows(tmp_path, monkeypatch, remote):
    """예전에 직접 수집해 둔 로컬 행은 처음 받을 때 비우고 공유 데이터로 맞춘다."""
    rcon, prefix = remote
    w = _writer(tmp_path, monkeypatch)
    shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    r = _reader(tmp_path)
    r.execute("CREATE TABLE posting_groups (posting_id INTEGER PRIMARY KEY, group_id INTEGER)")
    r.execute("INSERT INTO posting_groups VALUES (99, 99)")
    r.commit()
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    assert _rows(r, "SELECT * FROM posting_groups") == [(1, 1), (2, 2)]


def test_blob_columns_round_trip(tmp_path, monkeypatch, remote):
    """검색 벡터 같은 바이너리 칸도 그대로 올라가고 내려온다."""
    rcon, prefix = remote
    w = _writer(tmp_path, monkeypatch)
    w.execute("CREATE TABLE vecs (id INTEGER PRIMARY KEY, vector BLOB NOT NULL)")
    w.execute("INSERT INTO vecs VALUES (1, ?)", (bytes(range(256)) * 6,))
    w.commit()
    shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    r = _reader(tmp_path)
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    assert r.execute("SELECT vector FROM vecs").fetchone()[0] == bytes(range(256)) * 6


def test_publish_selected_tables_only(tmp_path, monkeypatch, remote):
    # 내려받은 DB에서도 지정한 표만 올리고, 수집 표는 올리지 않는다 (공고 분석 결과 보태기)
    rcon, prefix = remote
    w = _writer(tmp_path, monkeypatch)
    shared_db.publish(w, rcon, prefix=prefix, log=lambda *_: None)
    r = _reader(tmp_path)
    shared_db.pull(r, rcon, prefix=prefix, log=lambda *_: None)
    r.execute("CREATE TABLE posting_analysis (posting_id INTEGER PRIMARY KEY, run TEXT)")
    r.execute("INSERT INTO posting_analysis VALUES (1, 'r1')")
    r.execute("DELETE FROM postings")  # 수집 표가 바뀌어도 올라가지 않아야 한다
    r.commit()
    out = shared_db.publish(r, rcon, prefix=prefix, tables=["posting_analysis"], log=lambda *_: None)
    assert out["upserted"] == 1 and out["deleted"] == 0
    cur = rcon.cursor()
    cur.execute(f"SELECT COUNT(*) FROM `{prefix}postings`")
    assert cur.fetchone()[0] == 2
    with pytest.raises(RuntimeError):
        shared_db.publish(r, rcon, prefix=prefix, tables=["no_such_table"], log=lambda *_: None)
    # 받는 쪽은 새 표도 받는다
    r2 = sqlite3.connect(tmp_path / "reader2.db")
    shared_db.pull(r2, rcon, prefix=prefix, log=lambda *_: None)
    assert _rows(r2, "SELECT posting_id, run FROM posting_analysis") == [(1, "r1")]
