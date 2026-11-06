"""build_site_manifest.py로 분석한 개발 사이트 공고를 팀 공유 MySQL에 공고 행과 분석으로 함께 올린다.

순서 (공유 DB를 막 pull한 별도 SQLite 사본에서만 실행한다):
  1) seed    : 지금 공유 DB와 같은 행을 '이미 올림'으로 표시해, 이후 publish가 바뀐 행만 보내게 한다.
  2) apply   : 새 공고 행(new_postings.jsonl)을 넣고, 성공 분석만 가져온다. 이미 성공 분석이 있는 공고는 건드리지 않는다.
  3) publish : postings·posting_analysis 두 표만 올린다(collector.shared_db.publish --tables).
실패 분석은 올리지 않는다. 기존 행(다른 사람의 v4 결과 포함)을 실패로 덮지 않기 위해서다.

python publish_site_fill.py seed|apply|publish --db <pull한 jobs.db> [--dir <build 폴더> --labels <labels.jsonl> --run <이름>]
"""
import argparse
import json
import sqlite3
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))  # services/ai

from collector import analysis, shared_db

TABLES = ("postings", "posting_analysis")


def seed(con):
    con.executescript(shared_db.LOCAL_DDL)
    if con.execute("SELECT 1 FROM _shared_sync LIMIT 1").fetchone():
        raise SystemExit("이미 seed된 DB다")
    for name in TABLES:
        cols, pks = shared_db._columns(con, name)
        names = [c for c, _ in cols]
        rows = []
        for row in con.execute(f'SELECT {", ".join(chr(34) + c + chr(34) for c in names)} FROM "{name}"'):
            rows.append((name, json.dumps([row[i] for i in pks], ensure_ascii=False), shared_db._hash(row)))
        con.executemany("INSERT INTO _shared_sync(tbl,pk,hash) VALUES(?,?,?)", rows)
        print(f"[fill] seed {name}: {len(rows)}")
    con.commit()


def apply(con, folder, labels, run):
    if not con.execute("SELECT 1 FROM _shared_sync LIMIT 1").fetchone():
        raise SystemExit("seed 먼저")
    cols = [c[1] for c in con.execute("PRAGMA table_info(postings)")]
    added = 0
    # splitlines()는 본문 속 U+2028 등에서도 줄을 나눠 JSON이 깨진다. 개행 문자로만 나눈다
    for line in (folder / "new_postings.jsonl").read_text(encoding="utf-8").split("\n"):
        if not line.strip():
            continue
        r = json.loads(line)
        raw = json.dumps({"origin": "dev-site-api", "public_id": r["public_id"], "dev_row_id": r["dev_row_id"]},
                         ensure_ascii=False)
        seen = (r.get("first_seen") or "").replace("T", " ")[:19] or None
        values = {"id": r["id"], "source": r["source"], "source_id": r["source_id"], "title": r["title"], "org": r["org"],
                  "url": r["url"], "provider": None, "posted_date": r["posted_date"], "due_date": r["due_date"],
                  "raw": raw, "first_seen": seen, "last_seen": seen, "changed_at": seen}
        names = [c for c in cols if c in values]
        cur = con.execute(f"INSERT OR IGNORE INTO postings ({', '.join(names)}) VALUES ({', '.join('?' * len(names))})",
                          [values[c] for c in names])
        added += cur.rowcount
    print(f"[fill] 새 공고 행 {added}")
    done = {pid for (pid,) in con.execute("SELECT posting_id FROM posting_analysis WHERE status='ok'")}
    ok = folder / f"labels_ok_{run}.jsonl"
    kept = skipped = 0
    with ok.open("w", encoding="utf-8") as f:
        for line in Path(labels).read_text(encoding="utf-8").split("\n"):
            if not line.strip():
                continue
            r = json.loads(line)
            if r.get("status") != "ok" or int(r["id"]) in done:
                skipped += 1
                continue
            f.write(line + "\n")
            kept += 1
    print(f"[fill] 가져올 성공 분석 {kept}, 제외(실패·이미 성공) {skipped}")
    analysis.import_file(con, ok, folder / "manifest_site.jsonl", run)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("command", choices=["seed", "apply", "publish"])
    ap.add_argument("--db", type=Path, required=True)
    ap.add_argument("--dir", type=Path)
    ap.add_argument("--labels", type=Path)
    ap.add_argument("--run")
    a = ap.parse_args()
    con = sqlite3.connect(a.db)
    if a.command == "seed":
        seed(con)
    elif a.command == "apply":
        apply(con, a.dir, a.labels, a.run)
    else:
        remote = shared_db.connect_remote()
        print(shared_db.publish(con, remote, tables=list(TABLES)))


if __name__ == "__main__":
    main()
