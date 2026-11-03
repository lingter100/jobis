"""공유 게시의 동시 작성·중단 게시 watermark 보호 계약. 외부 DB에는 접속하지 않는다."""

from datetime import datetime, timedelta

import pytest

from collector import shared_db


class Server:
    def __init__(self):
        self.locks = {}


class Connection:
    def __init__(self, server=None, database="example", dictionary=False):
        self.server = server or Server()
        self.database = database
        self.dictionary = dictionary
        self.queries = []
        self.closed = False
        self.fail_release = False
        self.commits = 0
        self.watermark = datetime(2026, 11, 2, 1, 0)
        self.columns = {}

    def cursor(self):
        return Cursor(self)

    def commit(self):
        self.commits += 1

    def close(self):
        self.closed = True
        self.server.locks = {key: owner for key, owner in self.server.locks.items() if owner is not self}


class Cursor:
    def __init__(self, connection):
        self.connection = connection

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass

    def value(self, key, value):
        self.result = {key: value} if self.connection.dictionary else (value,)

    def execute(self, sql, params=None):
        connection = self.connection
        connection.queries.append((sql, params))
        if sql.startswith("SELECT DATABASE()"):
            self.value("database_name", connection.database)
        elif sql.startswith("SELECT GET_LOCK"):
            key = params[0]
            assert len(key) <= 64 and ", 0)" in sql
            acquired = key not in connection.server.locks
            if acquired:
                connection.server.locks[key] = connection
            self.value("acquired", int(acquired))
        elif sql.startswith("SELECT RELEASE_LOCK"):
            if connection.fail_release:
                raise RuntimeError("release transport failure")
            key = params[0]
            released = connection.server.locks.get(key) is connection
            if released:
                del connection.server.locks[key]
            self.value("released", int(released))
        elif sql.startswith("SELECT MAX(published_at)"):
            self.value("watermark", connection.watermark)
        elif "FROM information_schema.columns" in sql:
            prefix = params[1]
            columns = [(table, name) for table, name in connection.columns if table.startswith(prefix)]
            self.result = [{"table_name": table, "column_name": name} for table, name in columns] \
                if connection.dictionary else columns
        elif sql.startswith("SELECT MAX(`"):
            self.value("max_stamp", next(value for (table, name), value in connection.columns.items()
                                         if f"`{table}`" in sql and f"`{name}`" in sql))
        else:
            raise AssertionError(sql)

    def fetchone(self):
        return self.result

    def fetchall(self):
        return self.result


@pytest.mark.parametrize("dictionary", [False, True])
def test_competing_publisher_cannot_start_and_commit_does_not_release(dictionary):
    server = Server()
    first, second = Connection(server, dictionary=dictionary), Connection(server, dictionary=dictionary)
    with shared_db.publish_lock(first):
        first.commit()
        with pytest.raises(RuntimeError, match="다른 공유 게시"), shared_db.publish_lock(second):
            pytest.fail("동시 작성 진입")
        assert not any("RELEASE_LOCK" in sql for sql, _ in second.queries)
    with shared_db.publish_lock(second):
        assert list(server.locks.values()) == [second]
    assert not server.locks


def test_different_database_and_prefix_have_independent_locks():
    server = Server()
    first, second = Connection(server, "db_a"), Connection(server, "db_b")
    with shared_db.publish_lock(first), shared_db.publish_lock(second), shared_db.publish_lock(first, "test_"):
        assert len(server.locks) == 3
    assert not server.locks


def test_failed_publish_releases_lock_and_preserves_original_error(monkeypatch):
    remote = Connection()

    def fail(*_):
        assert list(remote.server.locks.values()) == [remote]
        remote.commit()
        raise ValueError("row write failed")

    monkeypatch.setattr(shared_db, "_publish_locked", fail)
    with pytest.raises(ValueError, match="row write failed"):
        shared_db.publish(None, remote)
    assert not remote.server.locks
    assert remote.commits == 1


def test_publish_body_is_never_called_when_another_writer_holds_lock(monkeypatch):
    server = Server()
    first, second = Connection(server), Connection(server)
    calls = []
    monkeypatch.setattr(shared_db, "_publish_locked", lambda *_: calls.append(True))
    with shared_db.publish_lock(first), pytest.raises(RuntimeError, match="다른 공유 게시"):
        shared_db.publish(None, second)
    assert calls == []


@pytest.mark.parametrize("body_fails", [False, True])
def test_release_transport_failure_closes_session_and_keeps_original_error(body_fails):
    remote = Connection()
    remote.fail_release = True
    expected = ValueError if body_fails else RuntimeError
    with pytest.raises(expected, match="body failed" if body_fails else "release transport failure"), (
        shared_db.publish_lock(remote)
    ):
        if body_fails:
            raise ValueError("body failed")
    assert remote.closed and not remote.server.locks


@pytest.mark.parametrize("dictionary", [False, True])
def test_completed_publication_is_read_only_and_accepts_equal_stamp(dictionary):
    remote = Connection(dictionary=dictionary)
    remote.columns = {
        ("collector_postings", "synced_at"): remote.watermark,
        ("collector_posting_analysis", "synced_at"): remote.watermark - timedelta(seconds=1),
        ("collector_deleted", "deleted_at"): None,
        ("collector_schema", "updated_at"): remote.watermark,
        ("unrelated_data", "synced_at"): remote.watermark + timedelta(days=1),
    }
    with shared_db.publish_lock(remote):
        assert shared_db.assert_publish_complete(remote) == remote.watermark
    assert remote.commits == 0
    assert all(sql.startswith("SELECT") for sql, _ in remote.queries)


@pytest.mark.parametrize("table,column", [
    ("collector_postings", "synced_at"),
    ("collector_posting_analysis", "synced_at"),
    ("collector_deleted", "deleted_at"),
    ("collector_schema", "updated_at"),
])
def test_partial_prior_publication_blocks_new_watermark(table, column):
    remote = Connection()
    remote.columns[(table, column)] = remote.watermark + timedelta(microseconds=1)
    with shared_db.publish_lock(remote), pytest.raises(RuntimeError, match="완료되지 않은 공유 게시"):
        shared_db.assert_publish_complete(remote)
    assert not remote.server.locks


def test_rows_without_any_completion_record_are_not_approved():
    remote = Connection()
    remote.columns[("collector_postings", "synced_at")] = remote.watermark
    remote.watermark = None
    with pytest.raises(RuntimeError, match="완료되지 않은 공유 게시"):
        shared_db.assert_publish_complete(remote)


def test_missing_selected_database_fails_before_acquiring_lock():
    remote = Connection(database=None)
    with pytest.raises(RuntimeError, match="DB가 선택"), shared_db.publish_lock(remote):
        pytest.fail("DB 없는 잠금 획득")
    assert not remote.server.locks and len(remote.queries) == 1
