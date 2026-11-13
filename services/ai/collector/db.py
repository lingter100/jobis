"""SQLite 저장소. (source, source_id)로 중복 없이 공고를 쌓는다."""
import json
import sqlite3
from datetime import datetime

from .config import DB_PATH

SCHEMA = """
CREATE TABLE IF NOT EXISTS postings (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,          -- alio_api, alio_web, work24, demoday, group:<key> ...
  source_id TEXT NOT NULL,       -- 출처 안에서의 공고 번호
  title TEXT, org TEXT, url TEXT,
  provider TEXT,                 -- 고용24 정보제공처(사람인, 원티드 등) 같은 원출처
  posted_date TEXT, due_date TEXT,
  raw TEXT,
  first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
  UNIQUE(source, source_id)
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY, source TEXT, started TEXT, finished TEXT,
  fetched INTEGER, new INTEGER, errors INTEGER, note TEXT
);
CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS source_health (
  source TEXT PRIMARY KEY,       -- 예: group:samsung, alio_api
  last_run TEXT, fetched INTEGER, expected INTEGER,  -- expected: 사이트가 표시한 총계(알 수 있을 때)
  ok INTEGER, error TEXT, duration_sec REAL
);
CREATE TABLE IF NOT EXISTS watch_targets (
  platform TEXT NOT NULL,        -- recruiter, greeting
  host TEXT NOT NULL,
  discovered_from TEXT, first_seen TEXT NOT NULL,
  last_checked TEXT, last_count INTEGER, last_error TEXT,
  PRIMARY KEY(platform, host)
);
-- 회사 홈페이지에서 찾은 채용 사이트 (discover_careers가 채우고 커리어링크·어플라이인 감시가 읽는다).
-- 탐색을 아직 안 돌렸어도 감시가 실패하지 않도록 여기서 만든다
CREATE TABLE IF NOT EXISTS career_discovery (
  company_id INTEGER PRIMARY KEY, homepage TEXT, checked TEXT, status TEXT,
  career_pages TEXT, platforms TEXT
);
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  source TEXT NOT NULL,          -- work24_company(공채기업정보), dart, smallgiant ...
  source_id TEXT NOT NULL,
  name TEXT, busino TEXT, size_class TEXT, homepage TEXT, career_url TEXT,
  raw TEXT, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL,
  UNIQUE(source, source_id)
);
"""


def now():
    return datetime.now().isoformat(timespec="seconds")


def connect():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(DB_PATH, timeout=120)
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
    # 공고 내용(마감일·제목)이 바뀐 시각. 원문을 그 뒤에 다시 받아야 하는지 판단한다 (없던 시절 공고는 NULL)
    if "changed_at" not in {r[1] for r in con.execute("PRAGMA table_info(postings)")}:
        con.execute("ALTER TABLE postings ADD COLUMN changed_at TEXT")
        con.commit()
    return con


def norm_due(d):
    """마감일을 YYYYMMDD(한국 시간)로 통일한다.
    출처마다 20261019 / 2026-10-02 / 2026-10-11T14:59:59Z(세계 표준시)로 달라서 마감 임박 계산이 틀렸다."""
    if not d:
        return None
    d = str(d).strip()
    if len(d) >= 20 and d[10] == "T" and (d.endswith("Z") or "+00:00" in d):
        from datetime import datetime as _dt, timedelta as _td
        try:
            t = _dt.strptime(d[:19], "%Y-%m-%dT%H:%M:%S") + _td(hours=9)
            return t.strftime("%Y%m%d")
        except ValueError:
            pass
    digits = "".join(ch for ch in d[:10] if ch.isdigit())
    return digits if len(digits) == 8 else None


def upsert(con, source, source_id, title, org, url, posted=None, due=None, provider=None, raw=None) -> bool:
    """새 공고면 True."""
    t = now()
    due = norm_due(due)
    cur = con.execute("SELECT id, due_date, title FROM postings WHERE source=? AND source_id=?", (source, str(source_id)))
    old = cur.fetchone()
    if old:
        # 마감일이 연장·변경되거나 제목이 바뀌면 회사가 공고를 고친 것 → 원문을 다시 받도록 시각을 남긴다
        changed = (due is not None and due != old[1]) or (title and old[2] and title != old[2])
        con.execute("UPDATE postings SET last_seen=?, due_date=COALESCE(?, due_date), title=COALESCE(?, title), "
                    "changed_at=CASE WHEN ? THEN ? ELSE changed_at END WHERE source=? AND source_id=?",
                    (t, due, title or None, 1 if changed else 0, t, source, str(source_id)))
        return False
    con.execute(
        "INSERT INTO postings(source,source_id,title,org,url,provider,posted_date,due_date,raw,first_seen,last_seen)"
        " VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        (source, str(source_id), title, org, url, provider, posted, due,
         json.dumps(raw, ensure_ascii=False) if raw is not None else None, t, t))
    from .logo_queue import enqueue
    enqueue(con, org)
    return True


def get_state(con, key, default=None):
    r = con.execute("SELECT value FROM state WHERE key=?", (key,)).fetchone()
    return r[0] if r else default


def set_state(con, key, value):
    con.execute("INSERT INTO state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, str(value)))


def log_run(con, source, started, fetched, new, errors, note=""):
    con.execute("INSERT INTO runs(source,started,finished,fetched,new,errors,note) VALUES(?,?,?,?,?,?,?)",
                (source, started, now(), fetched, new, errors, note))
    con.commit()


def upsert_company(con, source, source_id, name, busino=None, size_class=None, homepage=None, career_url=None, raw=None) -> bool:
    t = now()
    if con.execute("SELECT 1 FROM companies WHERE source=? AND source_id=?", (source, str(source_id))).fetchone():
        con.execute("UPDATE companies SET last_seen=?, homepage=COALESCE(?,homepage), career_url=COALESCE(?,career_url) "
                    "WHERE source=? AND source_id=?", (t, homepage, career_url, source, str(source_id)))
        return False
    con.execute("INSERT INTO companies(source,source_id,name,busino,size_class,homepage,career_url,raw,first_seen,last_seen)"
                " VALUES(?,?,?,?,?,?,?,?,?,?)",
                (source, str(source_id), name, busino, size_class, homepage, career_url,
                 json.dumps(raw, ensure_ascii=False) if raw is not None else None, t, t))
    return True


def set_health(con, source, fetched, expected=None, error=None, duration=None):
    ok = 1 if error is None and (expected is None or fetched >= expected) else 0
    con.execute("INSERT INTO source_health(source,last_run,fetched,expected,ok,error,duration_sec) VALUES(?,?,?,?,?,?,?) "
                "ON CONFLICT(source) DO UPDATE SET last_run=excluded.last_run, fetched=excluded.fetched, expected=excluded.expected, "
                "ok=excluded.ok, error=excluded.error, duration_sec=excluded.duration_sec",
                (source, now(), fetched, expected, ok, error, duration))
    con.commit()


def lookback_days(con, source, initial, overlap=2, minimum=2):
    """마지막 성공 실행 이후 + 여유(overlap)일만큼만 거슬러 본다. 처음이면 initial일."""
    from datetime import datetime
    r = con.execute("SELECT MAX(finished) FROM runs WHERE source=? AND errors=0 AND fetched>0", (source,)).fetchone()[0]
    if not r:
        return initial
    days = (datetime.now() - datetime.fromisoformat(r)).days + overlap
    return max(minimum, min(initial, days))
