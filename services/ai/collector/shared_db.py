"""팀 공유 MySQL로 수집 결과 올리기·내려받기.  python -m collector.shared_db publish | pull | status

수집은 한 곳(수집 담당 PC, 이후 EC2)에서만 돌린다. 그곳의 로컬 SQLite 결과를 공유 MySQL의 collector_* 표로 올리고,
팀원은 같은 표를 자기 로컬 SQLite로 내려받아 같은 데이터로 API·웹을 띄운다 (ADR-0009).
- 올리기: 행마다 해시를 비교해 바뀐 행만 보낸다. 로컬에서 지워진 행은 MySQL에서도 지우고 삭제 기록을 남긴다.
- 내려받기: 끝까지 올라간 마지막 시각까지만 받는다. 올리는 중인 행은 다음 내려받기에 들어온다.
- 공고 번호(id)를 그대로 올리므로 팀원 PC에서도 같은 공고 주소가 같은 공고를 연다.
- 원문 캡처 이미지(data/posting_images)는 올리지 않는다. 웹은 원문 HTML을 먼저 보여 준다.
"""
import argparse
import hashlib
import json
import socket
import ssl
import time
from contextlib import contextmanager

import pymysql

from . import details
from .config import MissingKey, load_env

PREFIX = "collector_"
BATCH_ROWS = 200

# 로컬 SQLite에만 두는 동기화 기록. 이름이 _로 시작하는 표는 올리지 않는다
LOCAL_DDL = """
CREATE TABLE IF NOT EXISTS _shared_sync (tbl TEXT NOT NULL, pk TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY(tbl, pk));
CREATE TABLE IF NOT EXISTS _shared_state (key TEXT PRIMARY KEY, value TEXT);
"""


def connect_remote():
    env = load_env()
    if not env.get("COLLECTOR_MYSQL_HOST"):
        raise MissingKey("COLLECTOR_MYSQL_HOST가 없습니다. 저장소 루트 .env에 공유 MySQL 접속 정보를 넣어야 합니다.")
    return pymysql.connect(
        host=env["COLLECTOR_MYSQL_HOST"], port=int(env.get("COLLECTOR_MYSQL_PORT") or 3306),
        user=env.get("COLLECTOR_MYSQL_USER"), password=env.get("COLLECTOR_MYSQL_PASSWORD"),
        database=env.get("COLLECTOR_MYSQL_DATABASE"), charset="utf8mb4",
        ssl=ssl.create_default_context(),  # 제공 DB는 TLS 필수. 인증서까지 확인한다
        connect_timeout=15, read_timeout=600, write_timeout=600)


def _tables(con):
    return [r[0] for r in con.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' "
        "ORDER BY name")]


def _columns(con, name):
    """[(이름, 선언 타입)], [기본 키 칸 위치]"""
    info = con.execute(f'PRAGMA table_info("{name}")').fetchall()
    cols = [(r[1], r[2]) for r in info]
    pks = [i for _, i in sorted((r[5], i) for i, r in enumerate(info) if r[5])]
    return cols, pks


def _mysql_type(decl, is_pk):
    d = (decl or "").upper()
    if "INT" in d:
        return "BIGINT"
    if any(t in d for t in ("REAL", "FLOA", "DOUB")):
        return "DOUBLE"
    if "BLOB" in d:  # 검색 벡터 등 바이너리
        return "LONGBLOB"
    # 출처 번호·호스트 같은 문자 키는 대소문자를 구분해 비교한다
    return "VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin" if is_pk else "LONGTEXT"


def _q(name):
    return "`" + name.replace("`", "``") + "`"


def _value(row, name):
    """수집기의 tuple cursor와 중앙 조회의 DictCursor를 모두 지원한다."""
    return row.get(name) if isinstance(row, dict) else row[0]


@contextmanager
def publish_lock(remote, prefix=PREFIX):
    """같은 DB/수집 표 묶음의 완료 watermark 작성자를 직렬화한다.

    MySQL named lock은 commit에 풀리지 않는다. 모든 부분 commit과 마지막
    완료 기록이 끝날 때까지 유지하며 잠금 경합 시 대기하지 않고 중단한다.
    이전 버전 작성자는 이 잠금을 따르지 않으므로 배포 전 실행 중인지 확인한다.
    """
    with remote.cursor() as cur:
        cur.execute("SELECT DATABASE() AS database_name")
        database = _value(cur.fetchone(), "database_name")
        if not database:
            raise RuntimeError("공유 게시 DB가 선택되지 않았습니다.")
        identity = f"{database}\0{prefix}".encode()
        lock_name = "jobis-publish:" + hashlib.sha256(identity).hexdigest()[:48]
        cur.execute("SELECT GET_LOCK(%s, 0) AS acquired", (lock_name,))
        if _value(cur.fetchone(), "acquired") != 1:
            raise RuntimeError("다른 공유 게시가 진행 중이거나 잠금을 얻지 못했습니다.")
    failed = False
    try:
        yield
    except BaseException:
        failed = True
        raise
    finally:
        try:
            with remote.cursor() as cur:
                cur.execute("SELECT RELEASE_LOCK(%s) AS released", (lock_name,))
                if _value(cur.fetchone(), "released") != 1:
                    raise RuntimeError("공유 게시 잠금 해제 상태를 확인하지 못했습니다.")
        except Exception:
            # 실패한 연결은 풀에 반환하지 않고 닫아 세션 잠금도 해제한다.
            remote.close()
            if not failed:
                raise


def assert_publish_complete(remote, prefix=PREFIX):
    """이전 게시의 일부 행을 새 완료 기록으로 승인하지 않도록 읽기 검사한다.

    apply 작성자는 publish_lock을 얻은 뒤 호출한다. 이전 게시가 중단되었다면
    그 게시를 복구하기 전까지 분석만으로 전역 watermark를 앞당길 수 없다.
    """
    with remote.cursor() as cur:
        cur.execute(f"SELECT MAX(published_at) AS watermark FROM {_q(prefix + 'publish')}")
        watermark = _value(cur.fetchone(), "watermark")
        cur.execute(
            "SELECT table_name AS table_name,column_name AS column_name FROM information_schema.columns "
            "WHERE table_schema=DATABASE() AND LEFT(table_name,%s)=%s AND "
            "(column_name='synced_at' OR (table_name=%s AND column_name='deleted_at') "
            "OR (table_name=%s AND column_name='updated_at')) ORDER BY table_name,column_name",
            (len(prefix), prefix, prefix + "deleted", prefix + "schema"),
        )
        columns = cur.fetchall()
        for column in columns:
            table, name = (column["table_name"], column["column_name"]) if isinstance(column, dict) else column
            cur.execute(f"SELECT MAX({_q(name)}) AS max_stamp FROM {_q(table)}")
            stamp = _value(cur.fetchone(), "max_stamp")
            if stamp is not None and (watermark is None or stamp > watermark):
                raise RuntimeError("완료되지 않은 공유 게시가 있습니다. 원래 게시를 복구한 뒤 다시 실행하세요.")
    return watermark


def _ensure_remote_meta(cur, prefix):
    cur.execute(f"""CREATE TABLE IF NOT EXISTS {_q(prefix + 'schema')} (
      table_name VARCHAR(64) NOT NULL PRIMARY KEY, sqlite_sql LONGTEXT NOT NULL, index_sql LONGTEXT NULL,
      updated_at DATETIME(6) NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='수집기 로컬 SQLite 표 정의. 내려받는 쪽이 같은 표를 만든다'""")
    cur.execute(f"""CREATE TABLE IF NOT EXISTS {_q(prefix + 'deleted')} (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, table_name VARCHAR(64) NOT NULL, pk_json VARCHAR(1024) NOT NULL,
      deleted_at DATETIME(6) NOT NULL, KEY ix_deleted_at (deleted_at))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='수집기에서 지운 행. 내려받는 쪽도 지운다'""")
    cur.execute(f"""CREATE TABLE IF NOT EXISTS {_q(prefix + 'publish')} (
      id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY, published_at DATETIME(6) NOT NULL, host VARCHAR(255) NOT NULL,
      upserted INT NOT NULL, deleted INT NOT NULL, seconds DOUBLE NOT NULL, KEY ix_published_at (published_at))
      ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      COMMENT='끝까지 마친 올리기 기록. 내려받기는 마지막 published_at까지만 받는다'""")


def _ensure_remote_table(cur, prefix, name, cols, pks, sqlite_sql, index_sql, stamp):
    table = prefix + name
    defs = [f"{_q(c)} {_mysql_type(t, i in pks)}" + (" NOT NULL" if i in pks else "") for i, (c, t) in enumerate(cols)]
    cur.execute(f"CREATE TABLE IF NOT EXISTS {_q(table)} ({', '.join(defs)}, synced_at DATETIME(6) NOT NULL, "
                f"PRIMARY KEY ({', '.join(_q(cols[i][0]) for i in pks)}), KEY ix_synced_at (synced_at)) "
                "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci")
    cur.execute("SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = %s",
                (table,))
    have = {r[0] for r in cur.fetchall()}
    for i, (c, t) in enumerate(cols):
        if c not in have:  # 수집기에 새 칸이 생기면 공유 표에도 붙인다
            cur.execute(f"ALTER TABLE {_q(table)} ADD COLUMN {_q(c)} {_mysql_type(t, False)}")
    cur.execute(f"INSERT INTO {_q(prefix + 'schema')} (table_name, sqlite_sql, index_sql, updated_at) VALUES (%s,%s,%s,%s) "
                "ON DUPLICATE KEY UPDATE sqlite_sql=VALUES(sqlite_sql), index_sql=VALUES(index_sql), updated_at=VALUES(updated_at)",
                (name, sqlite_sql, index_sql, stamp))


def _hash(row):
    return hashlib.sha1(json.dumps(row, ensure_ascii=False, default=str).encode()).hexdigest()


def _state(con, key, value=None):
    if value is None:
        r = con.execute("SELECT value FROM _shared_state WHERE key=?", (key,)).fetchone()
        return r[0] if r else None
    con.execute("INSERT INTO _shared_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (key, value))


def publish(con, remote, prefix=PREFIX, force=False, tables=None, log=print):
    """로컬 수집 DB에서 바뀐 행만 공유 MySQL에 올린다.

    tables를 주면 그 표만 올린다(다른 표는 올리지도 지우지도 않는다). 수집 DB가 아닌 곳에서 공고 분석 결과
    (posting_analysis)만 보탤 때 쓴다. 이때도 수집 표는 수집을 돌리는 한 곳에서만 올린다.
    """
    with publish_lock(remote, prefix):
        return _publish_locked(con, remote, prefix, force, tables, log)


def _publish_locked(con, remote, prefix, force, tables, log):
    """publish_lock 안에서만 호출한다. 기존 게시의 재개·부분 commit 계약을 유지한다."""
    t0 = time.time()
    con.executescript(LOCAL_DDL)
    if tables is not None:
        missing = set(tables) - set(_tables(con))
        if missing:
            raise RuntimeError(f"로컬에 없는 표: {sorted(missing)}")
    elif _state(con, "pulled_until") and not force:
        raise RuntimeError("내려받은 DB입니다. 공유 데이터는 수집을 돌리는 한 곳에서만 올립니다 (--force로 무시).")
    cur = remote.cursor()
    cur.execute("SELECT UTC_TIMESTAMP(6)")  # 수집 PC 시계가 틀려도 순서가 꼬이지 않게 DB 시각을 쓴다
    stamp = cur.fetchone()[0]
    _ensure_remote_meta(cur, prefix)
    remote.commit()
    upserted = deleted = 0
    for name in _tables(con):
        if tables is not None and name not in tables:
            continue
        cols, pks = _columns(con, name)
        if not pks:
            log(f"[shared_db] {name}: 기본 키가 없어 건너뜀")
            continue
        sqlite_sql = con.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone()[0]
        index_sql = ";\n".join(r[0] for r in con.execute(
            "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL", (name,)))
        _ensure_remote_table(cur, prefix, name, cols, pks, sqlite_sql, index_sql or None, stamp)
        remote.commit()

        names = [c for c, _ in cols]
        old = dict(con.execute("SELECT pk, hash FROM _shared_sync WHERE tbl=?", (name,)).fetchall())
        changed, seen = [], set()
        for row in con.execute(f'SELECT {", ".join(chr(34) + c + chr(34) for c in names)} FROM "{name}"'):
            pk = json.dumps([row[i] for i in pks], ensure_ascii=False)
            seen.add(pk)
            h = _hash(row)
            if old.get(pk) != h:
                changed.append((pk, h, row))

        sql = (f"INSERT INTO {_q(prefix + name)} ({', '.join(map(_q, names))}, synced_at) "
               f"VALUES ({', '.join(['%s'] * (len(names) + 1))}) ON DUPLICATE KEY UPDATE "
               + ", ".join(f"{_q(c)}=VALUES({_q(c)})" for c in names + ["synced_at"]))
        for i in range(0, len(changed), BATCH_ROWS):
            part = changed[i:i + BATCH_ROWS]
            cur.executemany(sql, [list(row) + [stamp] for _, _, row in part])
            remote.commit()
            # 공유 DB에 들어간 뒤에만 올린 것으로 기록한다. 도중에 끊기면 다음 실행이 나머지를 보낸다
            con.executemany("INSERT INTO _shared_sync(tbl,pk,hash) VALUES(?,?,?) "
                            "ON CONFLICT(tbl,pk) DO UPDATE SET hash=excluded.hash", [(name, pk, h) for pk, h, _ in part])
            con.commit()

        gone = [pk for pk in old if pk not in seen]
        key_cols = ", ".join(_q(names[i]) for i in pks)
        for i in range(0, len(gone), BATCH_ROWS):
            part = gone[i:i + BATCH_ROWS]
            keys = [json.loads(pk) for pk in part]
            holder = "(" + ", ".join(["%s"] * len(pks)) + ")"
            cur.execute(f"DELETE FROM {_q(prefix + name)} WHERE ({key_cols}) IN ({', '.join([holder] * len(keys))})",
                        [v for k in keys for v in k])
            cur.executemany(f"INSERT INTO {_q(prefix + 'deleted')} (table_name, pk_json, deleted_at) VALUES (%s,%s,%s)",
                            [(name, pk, stamp) for pk in part])
            remote.commit()
            con.executemany("DELETE FROM _shared_sync WHERE tbl=? AND pk=?", [(name, pk) for pk in part])
            con.commit()
        if changed or gone:
            log(f"[shared_db] {name}: 올림 {len(changed)}, 지움 {len(gone)}")
        upserted += len(changed)
        deleted += len(gone)

    seconds = round(time.time() - t0, 1)
    cur.execute(f"INSERT INTO {_q(prefix + 'publish')} (published_at, host, upserted, deleted, seconds) VALUES (%s,%s,%s,%s,%s)",
                (stamp, socket.gethostname(), upserted, deleted, seconds))
    remote.commit()
    return {"published_at": str(stamp), "upserted": upserted, "deleted": deleted, "seconds": seconds}


def pull(con, remote, prefix=PREFIX, reset=False, force=False, log=print):
    """공유 MySQL에서 지난번 이후 바뀐 행을 로컬 SQLite로 받는다."""
    t0 = time.time()
    con.executescript(LOCAL_DDL)
    if con.execute("SELECT 1 FROM _shared_sync LIMIT 1").fetchone() and not force:
        raise RuntimeError("이 DB는 공유 데이터를 올리는 수집 DB입니다. 내려받으면 수집 결과가 섞입니다 (--force로 무시).")
    cur = remote.cursor()
    try:
        cur.execute(f"SELECT MAX(published_at) FROM {_q(prefix + 'publish')}")
    except pymysql.err.ProgrammingError:
        return {"pulled_until": None, "rows": 0, "deleted": 0, "seconds": 0, "note": "아직 올린 데이터가 없습니다"}
    until = cur.fetchone()[0]
    if until is None:
        return {"pulled_until": None, "rows": 0, "deleted": 0, "seconds": 0, "note": "아직 올린 데이터가 없습니다"}
    since = None if reset else _state(con, "pulled_until")
    # 처음 받을 때는 예전에 직접 수집해 둔 행과 번호가 섞이지 않게 로컬 수집 표를 비우고 받는다
    reset = since is None
    since = since or "1970-01-01 00:00:00"

    cur.execute(f"SELECT table_name, sqlite_sql, index_sql FROM {_q(prefix + 'schema')}")
    schema = cur.fetchall()
    rows = 0
    for name, sqlite_sql, index_sql in schema:
        if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone():
            con.execute(sqlite_sql)
        for stmt in filter(None, (index_sql or "").split(";\n")):
            con.execute(stmt.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1))
        cur.execute("SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() "
                    "AND table_name = %s AND column_name <> 'synced_at' ORDER BY ordinal_position", (prefix + name,))
        names = [r[0] for r in cur.fetchall()]
        local = {r[1] for r in con.execute(f'PRAGMA table_info("{name}")')}
        for c in names:
            if c not in local:
                con.execute(f'ALTER TABLE "{name}" ADD COLUMN "{c}"')
        if reset:
            con.execute(f'DELETE FROM "{name}"')

        stream = remote.cursor(pymysql.cursors.SSCursor)  # 원문 HTML이 커서 한꺼번에 메모리에 올리지 않는다
        stream.execute(f"SELECT {', '.join(map(_q, names))} FROM {_q(prefix + name)} WHERE synced_at > %s AND synced_at <= %s",
                       (since, until))
        insert = f'INSERT OR REPLACE INTO "{name}" ({", ".join(chr(34) + c + chr(34) for c in names)}) VALUES ({", ".join("?" * len(names))})'
        count = 0
        while batch := stream.fetchmany(BATCH_ROWS):
            con.executemany(insert, batch)
            count += len(batch)
        stream.close()
        if count:
            log(f"[shared_db] {name}: 받음 {count}")
        rows += count

    deleted = 0
    if not reset:
        cur.execute(f"SELECT table_name, pk_json FROM {_q(prefix + 'deleted')} WHERE deleted_at > %s AND deleted_at <= %s",
                    (since, until))
        for name, pk_json in cur.fetchall():
            cols, pks = _columns(con, name)
            if not pks:
                continue
            where = " AND ".join(f'"{cols[i][0]}" = ?' for i in pks)
            deleted += con.execute(f'DELETE FROM "{name}" WHERE {where}', json.loads(pk_json)).rowcount
    _state(con, "pulled_until", str(until))
    con.commit()
    return {"pulled_until": str(until), "rows": rows, "deleted": deleted, "seconds": round(time.time() - t0, 1)}


def status(con, remote, prefix=PREFIX):
    cur = remote.cursor()
    out = {"local_pulled_until": None, "recent_publishes": [], "tables": {}}
    con.executescript(LOCAL_DDL)
    out["local_pulled_until"] = _state(con, "pulled_until")
    try:
        cur.execute(f"SELECT published_at, host, upserted, deleted, seconds FROM {_q(prefix + 'publish')} "
                    "ORDER BY id DESC LIMIT 5")
    except pymysql.err.ProgrammingError:
        return out
    out["recent_publishes"] = [[str(r[0]), *r[1:]] for r in cur.fetchall()]
    cur.execute(f"SELECT table_name FROM {_q(prefix + 'schema')} ORDER BY table_name")
    for (name,) in cur.fetchall():
        cur.execute(f"SELECT COUNT(*) FROM {_q(prefix + name)}")
        local = con.execute(f'SELECT COUNT(*) FROM "{name}"').fetchone()[0] if con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone() else 0
        out["tables"][name] = {"shared": cur.fetchone()[0], "local": local}
    return out


def main(argv=None):
    p = argparse.ArgumentParser(description="팀 공유 MySQL로 수집 결과 올리기·내려받기")
    p.add_argument("command", choices=["publish", "pull", "status"])
    p.add_argument("--reset", action="store_true", help="pull: 로컬 수집 표를 비우고 처음부터 다시 받기")
    p.add_argument("--force", action="store_true", help="올리는 DB/내려받은 DB 구분 검사를 건너뛰기")
    p.add_argument("--tables", nargs="+", help="publish: 이 표만 올리기 (예: posting_analysis). 다른 표는 건드리지 않는다")
    a = p.parse_args(argv)
    con = details.connect()
    remote = connect_remote()
    try:
        if a.command == "publish":
            result = publish(con, remote, force=a.force, tables=a.tables)
        elif a.command == "pull":
            result = pull(con, remote, reset=a.reset, force=a.force)
        else:
            result = status(con, remote)
        print(json.dumps(result, ensure_ascii=False, indent=1, default=str))
    finally:
        remote.close()
        con.close()


if __name__ == "__main__":
    main()
