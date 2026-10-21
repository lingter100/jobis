"""AI 서버. 지금은 수집한 채용공고를 웹 채용달력에 내려주는 API만 있다.

실행: uv run uvicorn app.main:app --reload --port 8000   (services/ai 에서)
"""
import copy
import json
import os
import sqlite3
from datetime import date
from typing import Annotated

from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse

from app.job_postings import list_job_postings
from collector import details
from collector.config import DB_PATH

app = FastAPI(title="B103 AI", version="0.1.0")

# 웹은 정적 export라 브라우저에서 바로 이 API를 부른다
origins = [o.strip() for o in os.environ.get("AI_CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET"], allow_headers=["*"])
# 공고 목록 JSON이 수 MB라 압축해서 보낸다
app.add_middleware(GZipMiddleware, minimum_size=2048)


def _connect() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise HTTPException(503, detail="수집 DB가 없습니다. 먼저 `uv run python -m collector.run`으로 공고를 수집하세요.")
    return details.connect()  # 원문 표의 새 칸까지 맞춘 연결


@app.get("/health")
def health():
    return {"status": "ok", "db": DB_PATH.exists()}


# 목록 계산(중복 합치기·묶기)과 JSON 직렬화는 수천 건에 몇 초 걸린다. 수집 DB가 그대로면 이전 결과를 쓴다.
# {(DB 상태, since, until): {"items": [...], "json": bytes | None}}
_list_cache: dict = {}


def _cache_entry(con, since=None, until=None):
    signature = con.execute("SELECT COUNT(*), MAX(id), MAX(last_seen) FROM postings").fetchone()
    groups = con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='posting_groups'").fetchone()
    if groups:
        signature += con.execute("SELECT COUNT(*), MAX(group_id) FROM posting_groups").fetchone()
    key = (signature, since, until)
    if key not in _list_cache:
        # 기간별로 하나씩만 두고, DB가 바뀐 옛 결과는 버린다
        for old in [k for k in _list_cache if k[1:] == key[1:]]:
            del _list_cache[old]
        _list_cache[key] = {"items": list_job_postings(con, since, until), "json": None}
    return _list_cache[key]


def _cached_list(con, since=None, until=None):
    return _cache_entry(con, since, until)["items"]


@app.get("/api/v1/job-postings")
def job_postings(
    since: Annotated[date | None, Query(description="이 날짜 이후 마감 공고만 (기본: 60일 전)")] = None,
    until: Annotated[date | None, Query(description="이 날짜 이전 시작 공고만")] = None,
):
    con = _connect()
    try:
        entry = _cache_entry(con, since, until)
    finally:
        con.close()
    # 같은 목록이면 만들어 둔 JSON을 그대로 보낸다
    if entry["json"] is None:
        items = entry["items"]
        entry["json"] = json.dumps({"items": items, "total": len(items)}, ensure_ascii=False).encode()
    return Response(entry["json"], media_type="application/json")


@app.get("/api/v1/job-postings/sources")
def sources():
    """출처별 마지막 수집 결과. 0건·실패를 화면에서 확인할 수 있게 한다."""
    con = _connect()
    try:
        rows = con.execute(
            "SELECT source, finished, fetched, errors, note FROM runs"
            " WHERE id IN (SELECT MAX(id) FROM runs GROUP BY source) ORDER BY source"
        ).fetchall()
        counts = dict(con.execute("SELECT source, COUNT(*) FROM postings GROUP BY source").fetchall())
    finally:
        con.close()
    return {"items": [{"source": s, "lastRunAt": f, "fetched": n, "errors": e, "note": note or None,
                       "stored": counts.get(s, 0)} for s, f, n, e, note in rows]}


@app.get("/api/v1/job-postings/{posting_id}")
def job_posting(posting_id: str):
    """공고 한 건. /sources보다 뒤에 둬야 경로가 겹치지 않는다. 웹 상세 화면이 정적 export라 id로 다시 받아 그린다. 지난 공고도 찾을 수 있게 기간 제한이 없다."""
    con = _connect()
    try:
        items = _cached_list(con, since=date.min)
        # 직무별 공고가 한 공고로 묶였으면 묶이기 전 id로도 찾는다
        item = next((it for it in items if it["id"] == posting_id
                     or any(pos["id"] == f"{posting_id}-1" for pos in it["positions"])), None)
        if item is None:
            raise HTTPException(404, detail="공고를 찾을 수 없습니다.")
        # 캐시된 목록에 본문이 섞이지 않도록 복사본에 붙인다
        item = copy.deepcopy(item)
        _attach_content(con, item)
    finally:
        con.close()
    return item


# 상세 화면을 열 때 본문이 아직 없으면 그 자리에서 받는 최대 직무 수 (나머지는 백그라운드 수집이 채운다)
ON_DEMAND_FETCH = 2


def _attach_content(con, item):
    """직무마다 원문 캡처(imageUrl)·본문(content)·문항을 붙인다. 아직 수집 전이면 앞쪽 몇 개는 바로 받는다."""
    positions = item["positions"]
    stored = details.get(con, [pos["rowId"] for pos in positions])
    versions = dict(con.execute(
        f"SELECT posting_id, version FROM posting_details WHERE posting_id IN ({','.join('?' * len(positions))})",
        [pos["rowId"] for pos in positions]).fetchall())
    for pos in positions[:ON_DEMAND_FETCH]:
        row_id = pos["rowId"]
        status = stored.get(row_id, (None,))[0]
        # 원문이 없거나 옛 규칙으로 가져왔으면 그 자리에서 다시 가져온다 (고용24 등은 HTTP라 1초 안)
        if details.needs_content(status, versions.get(row_id)):
            got = details.fetch_one(con, row_id)
            if got:
                stored[row_id] = got
    questions = details.get_questions(con, [pos["rowId"] for pos in positions])
    for pos in positions:
        status, html = stored.get(pos["rowId"], ("pending", None))
        pos["contentStatus"] = status
        pos["content"] = html if status == "ok" else None
        pos["imageUrl"] = _image_url(pos["rowId"])
        pos["questions"] = [{"id": f"q{i + 1}", **q} for i, q in enumerate(questions.get(pos["rowId"], []))]


def _image_url(row_id):
    path = details.image_path(row_id)
    if not path.exists():
        return None
    # 다시 찍으면 주소가 바뀌어 브라우저 캐시가 옛 이미지를 쓰지 않는다
    return f"/api/v1/posting-images/{row_id}.jpg?v={int(path.stat().st_mtime)}"


@app.get("/api/v1/posting-images/{row_id}.jpg")
def posting_image(row_id: int):
    """원문 캡처 이미지. 번호는 정수만 받아 다른 파일을 읽을 수 없다."""
    path = details.image_path(row_id)
    if not path.exists():
        raise HTTPException(404, detail="원문 캡처가 없습니다.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"})
