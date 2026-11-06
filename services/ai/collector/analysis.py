"""공고 분석 모델 묶음 결과(posting-extract.v3/v4)를 수집 DB에 넣고 꺼낸다.

    python -m collector.analysis import <labels.jsonl> --manifest <manifest.jsonl> --run 20261026
    python -m collector.analysis status

GPU 서버의 묶음 분석(`notebooks/posting_extract/serve_batch.sh`) 결과를 `posting_analysis` 표에 공고 행 번호로 넣는다.
표 이름이 _로 시작하지 않으므로 `collector.shared_db publish`가 다른 수집 표와 함께 팀 공유 MySQL로 올린다.
이 표는 개발용 미리보기다. 어댑터 검증(app.ai.posting_intake)·게시 판정(ADR-0037·0045)을 거친 결과가 아니다.
"""
import argparse
import json
import sqlite3
from pathlib import Path

from . import db
from .condition_audit import AUDITED_POSTPROCESS, AUDITED_PROMPTS, require_valid

DDL = """
CREATE TABLE IF NOT EXISTS posting_analysis (
  posting_id INTEGER PRIMARY KEY,   -- postings.id (수집기 공고 행 번호)
  run TEXT NOT NULL,                -- 묶음 분석 실행 태그 (예: 20261026)
  status TEXT NOT NULL,             -- ok / failed
  model TEXT, prompt_version TEXT, postprocess_version TEXT,
  input_url TEXT,                   -- 분석할 때 본 공고 주소. 지금 공고 주소와 다르면 다른 공고일 수 있다
  input_mode TEXT,                  -- text / image
  label TEXT,                       -- posting-extract.v3/v4 JSON (status=ok일 때)
  stats TEXT, error TEXT,
  analyzed_at TEXT, imported_at TEXT NOT NULL
);
"""
SCHEMA_VERSIONS = ("posting-extract.v3", "posting-extract.v4")


def ensure(con):
    con.executescript(DDL)


def _lines(path):
    # 본문 U+2028을 행 구분자로 보지 않는다(TS-0003). 전체 원출력 JSONL을
    # read_text/split으로 중복 적재하지 않고 파일의 실제 개행 단위로 읽는다.
    with Path(path).open(encoding="utf-8") as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)


def _pick(records):
    """공고마다 한 건: 성공이 실패보다 앞서고, 같은 상태면 나중 기록을 쓴다 (재시도 결과)."""
    best = {}
    for r in records:
        key = int(r["id"])
        if key not in best or r.get("status") == "ok" or best[key].get("status") != "ok":
            best[key] = r
    return best


def import_file(con, labels, manifest, run, postprocess_version=None, log=print):
    ensure(con)
    inputs = {int(it["id"]): it for it in _lines(manifest)}
    url_of = {}
    by_url = {}
    for pid, source, url in con.execute("SELECT id, source, url FROM postings"):
        url_of[pid] = url
        by_url.setdefault((source, url), []).append(pid)
    counts = {"ok": 0, "failed": 0, "not_in_db": 0, "remapped": 0}
    stamp = db.now()
    rows = []
    for src_id, r in _pick(_lines(labels)).items():
        it = inputs.get(src_id, {})
        url = (it.get("meta") or {}).get("url")
        # 분석한 DB와 이 DB의 행 번호가 다를 수 있다(다른 곳에서 받은 수집 DB). 같은 번호의 주소가 다르면 출처+주소로 다시 찾는다
        pid = src_id
        if url and url_of.get(pid) != url:
            match = by_url.get((it.get("source"), url), [])
            pid = match[0] if len(match) == 1 else None
            counts["remapped"] += pid is not None
        if pid not in url_of:
            counts["not_in_db"] += 1
            continue
        label = r.get("label") if r.get("status") == "ok" else None
        status, error = ("ok", None) if label else ("failed", r.get("error") or "no_label")
        if label and label.get("schema_version") not in SCHEMA_VERSIONS:
            status, error, label = "failed", f"schema_version:{label.get('schema_version')}", None
        version = r.get("postprocess_version") or postprocess_version or (
            "v4.0" if label and label["schema_version"] == "posting-extract.v4" else "v3.5"
        )
        # 확장 생산자가 ok를 잘못 붙여도 원문 기준 의미 검사를 거치기 전에는 정상 저장하지 않는다.
        # 과거 v3/v4.0 결과는 기존 계약으로 보존하며 새 검증을 수행한 것처럼 버전을 바꾸지 않는다.
        if label and (version in AUDITED_POSTPROCESS or r.get("prompt_version") in AUDITED_PROMPTS):
            try:
                from app.ai.v3_payload import validate_label

                validate_label(label)
                if label["schema_version"] != "posting-extract.v4" or not isinstance(it.get("text"), str):
                    raise ValueError("semantic_validation:missing_text_or_schema")
                require_valid(label, it["text"])
            except (ValueError, TypeError, KeyError):
                status, error, label = "failed", "semantic_validation_failed", None
        counts[status] += 1
        rows.append((pid, run, status, r.get("model"), r.get("prompt_version"), version, url, it.get("mode"),
                     json.dumps(label, ensure_ascii=False) if label else None,
                     json.dumps(r.get("stats"), ensure_ascii=False) if r.get("stats") else None,
                     error, r.get("created_at"), stamp))
    con.executemany("""INSERT INTO posting_analysis VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(posting_id) DO UPDATE SET run=excluded.run, status=excluded.status, model=excluded.model,
          prompt_version=excluded.prompt_version, postprocess_version=excluded.postprocess_version,
          input_url=excluded.input_url, input_mode=excluded.input_mode, label=excluded.label, stats=excluded.stats,
          error=excluded.error, analyzed_at=excluded.analyzed_at, imported_at=excluded.imported_at""", rows)
    con.commit()
    log(f"[analysis] {run}: 성공 {counts['ok']}, 실패 {counts['failed']}, 수집 DB에 없는 공고 {counts['not_in_db']}, "
        f"주소로 다시 맞춘 공고 {counts['remapped']}")
    return counts


def read(con, row_ids):
    """{행 번호: dict}. 표가 없거나(아직 받지 않음) 결과가 없는 공고는 빠진다."""
    if not row_ids:
        return {}
    try:
        cur = con.execute(
            f"SELECT a.*, p.url FROM posting_analysis a JOIN postings p ON p.id = a.posting_id "
            f"WHERE a.posting_id IN ({','.join('?' * len(row_ids))})", list(row_ids))
    except sqlite3.OperationalError as exc:
        if "no such table" in str(exc):
            return {}
        raise
    names = [d[0] for d in cur.description]
    out = {}
    for row in cur.fetchall():
        r = dict(zip(names, row))
        out[r["posting_id"]] = {
            "status": r["status"], "run": r["run"], "model": r["model"], "promptVersion": r["prompt_version"],
            "postprocessVersion": r["postprocess_version"], "inputMode": r["input_mode"],
            "inputMatchesPosting": r["input_url"] is None or r["input_url"] == r["url"],
            "analyzedAt": r["analyzed_at"], "label": json.loads(r["label"]) if r["label"] else None,
            "error": r["error"],
        }
    return out


def status(con):
    try:
        return [dict(zip(("run", "status", "count"), r)) for r in con.execute(
            "SELECT run, status, count(*) FROM posting_analysis GROUP BY run, status ORDER BY run, status")]
    except sqlite3.OperationalError:
        return []


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    imp = sub.add_parser("import", help="묶음 분석 결과 넣기")
    imp.add_argument("labels", type=Path)
    imp.add_argument("--manifest", type=Path, required=True, help="같은 실행의 manifest_serving.jsonl")
    imp.add_argument("--run", required=True)
    imp.add_argument("--postprocess-version", help="실행 기록에 없는 후처리 버전 지정 (생략 시 스키마별 기본값)")
    sub.add_parser("status", help="실행별 결과 수")
    a = ap.parse_args()
    con = db.connect()
    if a.cmd == "import":
        import_file(con, a.labels, a.manifest, a.run, a.postprocess_version)
    else:
        for r in status(con):
            print(r)


if __name__ == "__main__":
    main()
