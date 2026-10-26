"""저장 원문을 먼저 전달하고 기존 수집기 호출을 요청 처리와 분리한다."""
import sqlite3
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager
from pathlib import Path

from collector import details


class CollectionBusy(Exception):
    """정기 수집 또는 다른 API 작업자가 원문을 갱신하고 있다."""


@contextmanager
def collection_slot(database):
    # 138번 운영 작업과 같은 별도 잠금 DB. 실제 공고 DB의 읽기를 막지 않는다.
    directory = Path(database).parent / "collector_operations"
    directory.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(directory / "operation-lock.db", timeout=0)
    try:
        try:
            con.execute("BEGIN IMMEDIATE")
        except sqlite3.OperationalError as exc:
            if getattr(exc, "sqlite_errorcode", None) in (sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED):
                raise CollectionBusy from exc
            raise
        yield
    finally:
        con.rollback()
        con.close()


def refresh_existing(database, posting_id):
    """파서는 수정하지 않는다. 별도 연결과 운영 잠금 안에서 기존 함수를 호출한다."""
    with collection_slot(database):
        con = sqlite3.connect(Path(database).resolve().as_uri() + "?mode=rw", uri=True, timeout=3)
        try:
            # 대기 중 정기 수집이 이미 채웠으면 fetch_one이 기존 결과를 반환한다.
            details.fetch_one(con, posting_id)
        finally:
            con.close()


class RefreshWorker:
    """프로세스당 한 작업자·최대 32건. 재시작 시 버리는 조회 편의용 대기열."""

    def __init__(self, refresh=refresh_existing, capacity=32, retry_seconds=30, cooldown_seconds=60):
        self.refresh = refresh
        self.capacity = capacity
        self.retry_seconds = retry_seconds
        self.cooldown_seconds = cooldown_seconds
        self.condition = threading.Condition()
        self.jobs = OrderedDict()
        self.failures = OrderedDict()
        self.stopping = False
        self.thread = None

    def request(self, database, posting_id):
        key = (str(Path(database).resolve()), posting_id)
        with self.condition:
            if self.stopping:
                return "deferred"
            if key in self.jobs:
                return self.jobs[key]
            if time.monotonic() < self.failures.get(key, 0):
                return "deferred"
            if len(self.jobs) >= self.capacity:
                return "deferred"
            self.jobs[key] = "queued"
            if self.thread is None:
                self.thread = threading.Thread(target=self._run, name="posting-refresh", daemon=True)
                self.thread.start()
            self.condition.notify_all()
            return "queued"

    def _run(self):
        while True:
            with self.condition:
                self.condition.wait_for(lambda: self.stopping or bool(self.jobs))
                if self.stopping:
                    return
                key = next(iter(self.jobs))
                self.jobs[key] = "running"
            busy = False
            try:
                self.refresh(*key)
            except CollectionBusy:
                busy = True
            except Exception as exc:  # noqa: BLE001 - 파서 실패도 작업자를 종료시키지 않는 경계
                # URL·원문·예외 전문은 기록하지 않는다. 실패를 수집 성공으로 승격하지 않는다.
                print(f"[posting-refresh] {type(exc).__name__}", flush=True)
                with self.condition:
                    self.failures[key] = time.monotonic() + self.cooldown_seconds
                    while len(self.failures) > self.capacity:
                        self.failures.popitem(last=False)
            with self.condition:
                if busy:
                    self.jobs[key] = "queued"
                    # 정기 수집과 경합할 때 신규 조회가 들어와도 재시도 간격은 유지한다.
                    self.condition.wait_for(lambda: self.stopping, timeout=self.retry_seconds)
                else:
                    self.jobs.pop(key, None)
                self.condition.notify_all()

    def close(self):
        with self.condition:
            self.stopping = True
            self.condition.notify_all()
        if self.thread is not None:
            self.thread.join(timeout=1)


def read_content(con, posting_ids, worker=None, refresh_limit=2):
    """DB에 저장된 상태만 읽는다. 최신 원문/전체 지원 문항의 확인을 의미하지 않는다."""
    if not posting_ids:
        return {}, {}
    marks = ",".join("?" * len(posting_ids))
    rows = con.execute(
        f"SELECT posting_id,status,html,version,fetched_at FROM posting_details WHERE posting_id IN ({marks})",
        posting_ids,
    ).fetchall()
    records = {row[0]: row[1:] for row in rows}
    database = con.execute("PRAGMA database_list").fetchone()[2]
    stored, delivery = {}, {}
    requested = 0
    for posting_id in dict.fromkeys(posting_ids):
        status, html, version, fetched_at = records.get(posting_id, (None, None, None, None))
        stored[posting_id] = (status or "pending", html)
        needs_refresh = details.needs_content(status, version)
        state = "not_needed"
        if needs_refresh:
            state = "deferred"
            if worker is not None and database and requested < refresh_limit:
                state = worker.request(database, posting_id)
                requested += 1
        delivery[posting_id] = {
            "schemaVersion": "posting-delivery.v1",
            "state": "missing" if status is None else "stale" if needs_refresh else "stored",
            "storedVersion": version,
            "expectedVersion": details.CONTENT_VERSION,
            "fetchedAt": fetched_at,
            "refreshState": state,
            "retryAfterSeconds": 30 if needs_refresh else None,
        }
    return stored, delivery
