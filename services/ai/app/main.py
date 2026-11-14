"""AI 서버. 지금은 수집한 채용공고를 웹 채용달력에 내려주는 API만 있다.

실행: uv run uvicorn app.main:app --reload --port 8000   (services/ai 에서)
"""
import copy
import gzip
import hashlib
import json
import os
import sqlite3
import threading
import time
from contextlib import asynccontextmanager, closing
from datetime import date
from typing import Annotated, Literal

import anyio.to_thread
from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict, Field

from app import analysis_lookup, analysis_worker, images, nl_jobs, nl_query, recommend, rerank, semantic, worker_auth
from app.ai import central_analysis
from app.ai.automation_model_relay import router as automation_model_relay_router, start_model_relay_from_env
from app.ai.cover_letter_router import router as cover_letter_router
from app.ai.form_check_worker import configured_worker
from app.ai.material_match_router import router as material_match_router
from app.ai.material_set_router import router as material_set_router
from app.ai.posting_delivery import RefreshWorker, read_content
from app.ai.question_suggestion_router import router as question_suggestion_router
from app.ai.session_form_router import router as session_form_router
from app.ai.source_record_router import router as source_record_router
from app.ai.web_action_router import router as web_action_router
from app.companies import router as companies_router
from app.job_postings import is_new, list_job_postings
from app.posting_format import FormatService
from app.posting_format import router as posting_format_router
from collector import application_resolver, company_logos, details
from collector.config import DB_PATH

FORMAT_ENABLED = os.environ.get("POSTING_FORMAT_ENABLED") == "1"
# 요청을 처리하는 스레드 수. AI 정밀 추천은 GPU 결과를 기다리는 동안 스레드 하나를 잡고 있어,
# 기본값(40)이면 40명이 기다리는 사이 다른 요청까지 줄을 선다(EXP-0178).
REQUEST_THREADS = int(os.environ.get("AI_REQUEST_THREADS", "256"))


@asynccontextmanager
async def _lifespan(_app):
    anyio.to_thread.current_default_thread_limiter().total_tokens = REQUEST_THREADS
    # 새 배포도 빈 목록을 정상 응답하되 실제 수집 건수는 health에서 구분한다.
    with closing(details.connect()):
        pass
    _list_cache.clear()
    _refreshing.clear()
    _refreshed_at.clear()
    recommend.recent.clear()
    global _content_worker, _logo_worker, _application_worker
    _content_worker = RefreshWorker()
    _app.state.posting_formats = FormatService(DB_PATH) if FORMAT_ENABLED else None
    _warm()
    form_worker = configured_worker()
    _logo_worker = company_logos.LogoWorker()
    _application_worker = application_resolver.ResolverWorker(connect=_connect)
    _app.state.model_relay = None
    try:
        _app.state.model_relay = start_model_relay_from_env()
        yield
    finally:
        if _app.state.model_relay is not None:
            _app.state.model_relay.close()
            _app.state.model_relay = None
        _application_worker.close()
        _application_worker = None
        _logo_worker.close()
        _logo_worker = None
        if form_worker:
            form_worker.close()
        _content_worker.close()
        _content_worker = None


app = FastAPI(title="B103 AI", version="0.1.0", lifespan=_lifespan)
app.include_router(companies_router)
app.include_router(cover_letter_router)
app.include_router(session_form_router)
app.include_router(material_match_router)
app.include_router(material_set_router)
app.include_router(source_record_router)
app.include_router(web_action_router)
app.include_router(question_suggestion_router)
app.include_router(automation_model_relay_router)
app.include_router(posting_format_router)
_content_worker = None
_logo_worker = None
_application_worker = None

# 웹은 정적 export라 브라우저에서 바로 이 API를 부른다
origins = [o.strip() for o in os.environ.get("AI_CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"], allow_headers=["*"])
# 공고 목록 JSON이 수 MB라 압축해서 보낸다
app.add_middleware(GZipMiddleware, minimum_size=2048)


def _connect() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise HTTPException(503, detail="수집 DB가 없습니다. 먼저 `uv run python -m collector.run`으로 공고를 수집하세요.")
    return details.connect()  # 원문 표의 새 칸까지 맞춘 연결


@app.get("/health")
def health(response: Response):
    try:
        # 파일 존재만으로 준비 완료를 표시하지 않고 읽기 전용으로 필수 표를 확인한다.
        with closing(sqlite3.connect(f"{DB_PATH.resolve().as_uri()}?mode=ro", uri=True, timeout=2)) as con:
            postings = con.execute("SELECT COUNT(*) FROM postings").fetchone()[0]
            for table in ("posting_details", "posting_questions", "runs"):
                con.execute(f"SELECT 1 FROM {table} LIMIT 1")
    except sqlite3.Error:
        response.status_code = 503
        return {"status": "not_ready", "db": False, "postings": None}
    return {"status": "ok", "db": True, "postings": postings}


# 목록 계산(중복 합치기·묶기)과 JSON 직렬화는 1초 가까이 걸린다. 수집 DB가 그대로면 이전 결과를 쓴다.
# 수집으로 DB가 바뀌면 직전 결과로 바로 답하고 새 목록은 뒤에서 계산해 바꿔 끼운다 (stale-while-revalidate).
# {(DB 상태, since, until): {"items": [...], "json", "gz", "etag", "by_id"}}
_list_cache: dict = {}
# 공개 날짜 필터마다 전체 목록을 보관하므로 요청 수에 따라 메모리가 늘지 않게 제한한다.
LIST_CACHE_MAX_PERIODS = 8
_refreshing: set = set()
_cache_lock = threading.Lock()
# 목록을 다시 계산하는 최소 간격. 로고·지원 링크 갱신으로 DB가 잇달아 바뀌면 목록과 추천 색인을 계속 다시 만들어
# (서버에서 한 번에 수 초, 그동안 다른 요청이 느려진다) 동시 요청이 밀린다(EXP-0178). 그 사이에는 직전 목록으로 답한다.
REFRESH_MIN_GAP_SEC = 30.0
_refreshed_at: dict = {}
# 시험에서는 바뀐 DB를 바로 반영해야 결과를 확인할 수 있다
SYNC_REFRESH = False
# 단서가 없어 기본값으로 둔 직무를 맞춤 추천이 분석 요건으로 다시 정한 분야 {행 ID: 분야} (EXP-0042).
# 목록·검색의 직무 필터도 같은 분야를 쓰도록 캐시에 덮어쓰고, 새로 계산하는 목록에도 적용한다.
_category_overrides: dict = {}


def _signature(con):
    signature = con.execute("SELECT COUNT(*), MAX(id), MAX(last_seen) FROM postings").fetchone()
    groups = con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='posting_groups'").fetchone()
    if groups:
        signature += con.execute("SELECT COUNT(*), MAX(group_id) FROM posting_groups").fetchone()
    # 문항이 새로 생기면 목록의 questionCount도 바뀌어야 한다
    signature += con.execute("SELECT COUNT(*), SUM(length(questions)) FROM posting_questions").fetchone()
    manifest = company_logos.cache_dir(con) / "index.json"
    signature += (manifest.stat().st_mtime_ns if manifest.exists() else 0,)
    link_revision = application_resolver.revision(con)
    signature += (link_revision.stat().st_mtime_ns if link_revision.exists() else 0,)
    return signature


@app.get("/api/v1/company-logos/{filename}")
def company_logo(filename: str):
    import re
    if not re.fullmatch(r"[0-9a-f]{64}\.(?:png|svg)", filename):
        raise HTTPException(404, detail="기업 로고가 없습니다.")
    path = DB_PATH.parent / "company_logos" / filename
    if not path.is_file():
        raise HTTPException(404, detail="기업 로고가 없습니다.")
    mime = "image/svg+xml" if filename.endswith(".svg") else "image/png"
    return FileResponse(path, media_type=mime, headers={"Cache-Control": "public, max-age=31536000, immutable", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox", "X-Content-Type-Options": "nosniff"})


def _build(con, since, until):
    entry = {"items": list_job_postings(con, since, until),
             "json": None, "gz": None, "etag": None, "by_id": None, "search": None}
    _patch_categories(entry["items"])
    _encode(entry)
    return entry


def _patch_categories(items):
    changed = False
    for item in items:
        for pos in item["positions"]:
            category = _category_overrides.get(pos["rowId"])
            if category and pos["category"] != category:
                pos["category"] = category
                changed = True
    return changed


def _share_categories(engine):
    """맞춤 추천이 다시 정한 분야를 목록 캐시에 반영한다. 바뀐 목록은 JSON·검색 색인을 다시 만든다(추천 색인은 둔다)."""
    if getattr(engine, "categories_shared", False):
        return
    new = {pos["rowId"]: category for category, (_, pos) in zip(engine.categories, engine.pairs)
           if category != pos["category"]}
    with _cache_lock:
        _category_overrides.update(new)
        for entry in _list_cache.values():
            if _patch_categories(entry["items"]):
                entry.update(json=None, gz=None, etag=None, search=None)
    engine.categories_shared = True


def _store(key, entry):
    with _cache_lock:
        # 기간별로 하나씩만 두고, DB가 바뀐 옛 결과는 버린다
        for old in [k for k in _list_cache if k[1:] == key[1:] and k != key]:
            del _list_cache[old]
        _list_cache.pop(key, None)
        _list_cache[key] = entry
        while len(_list_cache) > LIST_CACHE_MAX_PERIODS:
            del _list_cache[next(iter(_list_cache))]
        _prune_refresh_times()


def _prune_refresh_times():
    """호출자는 _cache_lock을 보유한다. 진행 중 갱신의 중복 방지는 유지한다."""
    periods = {key[1:] for key in _list_cache} | _refreshing
    for params in list(_refreshed_at):
        if params not in periods:
            del _refreshed_at[params]


def _refresh_later(since, until):
    params = (since, until)
    with _cache_lock:
        if (len(_refreshing) >= LIST_CACHE_MAX_PERIODS or params in _refreshing
                or time.monotonic() - _refreshed_at.get(params, -REFRESH_MIN_GAP_SEC) < REFRESH_MIN_GAP_SEC):
            return
        _refreshing.add(params)
        _refreshed_at[params] = time.monotonic()

    def work():
        try:
            con = _connect()
            try:
                key = (_signature(con), since, until)
                _store(key, _build(con, since, until))
            finally:
                con.close()
        except Exception as e:  # 다음 요청이 다시 시도한다
            print(f"[cache] 목록 새로 계산 실패: {e}", flush=True)
        finally:
            with _cache_lock:
                _refreshing.discard(params)
                _prune_refresh_times()
    threading.Thread(target=work, daemon=True).start()


def _cache_entry(con, since=None, until=None):
    key = (_signature(con), since, until)
    with _cache_lock:
        entry = _list_cache.pop(key, None)
        if entry is not None:
            _list_cache[key] = entry
        stale = next((e for k, e in _list_cache.items() if k[1:] == key[1:]), None)
    if entry is not None:
        return entry
    if stale is not None and not SYNC_REFRESH:
        _refresh_later(since, until)
        return stale
    entry = _build(con, since, until)  # 처음 한 번만 기다린다 (서버 시작 때 미리 계산해 둔다)
    _store(key, entry)
    return entry


@app.get("/api/v1/job-posting-metadata")
def job_posting_metadata(ids: Annotated[str, Query(max_length=3600)]):
    keys = list(dict.fromkeys(ids.split(",")))
    if len(keys) > 24:
        raise HTTPException(400, detail="한 번에 24개 공고까지 조회할 수 있습니다.")
    with closing(_connect()) as con:
        entry = _cache_entry(con)
        values = {item["id"]: item for item in entry["items"]}
        items = []
        for key in keys:
            if key not in values:
                continue
            posting = values[key]
            patch = {k: posting[k] for k in ("id", "employmentTypes", "logoUrl", "applyUrl") if k in posting}
            patch["positions"] = [{k: p[k] for k in ("id", "employmentTypes", "employmentType", "applyUrl", "applicationClosed", "applicationLinkStatus") if k in p} for p in posting["positions"]]
            items.append(patch)
    if _application_worker is not None:
        _application_worker.request([p["rowId"] for key in keys if key in values for p in values[key]["positions"] if p.get("rowId")])
    if _logo_worker is not None:
        _logo_worker.request([values[key]["companyName"] for key in keys if key in values and not values[key].get("logoUrl")])
    return {"items": items, "pending": any(not p.get("logoUrl") or not p.get("employmentTypes") for p in items)}


@app.get("/api/v1/job-postings")
def job_postings(
    request: Request,
    since: Annotated[date | None, Query(description="이 날짜 이후 마감 공고만 (기본: 60일 전)")] = None,
    until: Annotated[date | None, Query(description="이 날짜 이전 시작 공고만")] = None,
    new_since: Annotated[date | None, Query(alias="newSince",
                                            description="이 날짜 이후 처음 보았거나 직무가 더해진 공고만 (새 공고)")] = None,
    has_questions: Annotated[bool, Query(alias="hasQuestions", description="자소서 문항이 있는 공고만")] = False,
):
    con = _connect()
    try:
        entry = _cache_entry(con, since, until)
    finally:
        con.close()
    if new_since or has_questions:
        items = [p for p in entry["items"]
                 if (not new_since or is_new(p, new_since)) and (not has_questions or p["questionCount"])]
        return Response(json.dumps({"items": items, "total": len(items)}, ensure_ascii=False).encode(),
                        media_type="application/json")
    # 같은 목록이면 만들어 둔 JSON·압축본을 그대로 보낸다 (12MB JSON을 요청마다 압축하면 0.6초 걸렸다)
    _encode(entry)
    # 목록이 그대로면 브라우저가 가진 사본을 쓰게 한다 (다시 열 때 1.2MB 대신 빈 응답 304)
    cache = {"ETag": entry["etag"], "Cache-Control": "no-cache", "Vary": "Accept-Encoding"}
    if request.headers.get("if-none-match") == entry["etag"]:
        return Response(status_code=304, headers=cache)
    if "gzip" in (request.headers.get("accept-encoding") or ""):
        return Response(entry["gz"], media_type="application/json", headers={**cache, "Content-Encoding": "gzip"})
    return Response(entry["json"], media_type="application/json", headers=cache)


def _encode(entry):
    if entry["json"] is None:
        items = entry["items"]
        entry["json"] = json.dumps({"items": items, "total": len(items)}, ensure_ascii=False).encode()
        entry["gz"] = gzip.compress(entry["json"], compresslevel=6)
        entry["etag"] = '"' + hashlib.sha1(entry["json"]).hexdigest()[:20] + '"'


def _warm():
    """서버가 뜨자마자 달력 목록과 상세 조회용 전체 목록을 미리 계산해 첫 방문자가 기다리지 않게 한다 (백그라운드)."""
    def work():
        try:
            con = _connect()
            try:
                # 맞춤 추천이 가장 먼저 준비되게 진행 중 목록·추천 색인부터 만든다. 임베딩 모델 로딩은 CPU 1개에서 수 분 걸려
                # 맨 뒤로 미루고, 그동안 추천은 모델 없이(의미 유사도 순위만 빼고) 답한다(EXP-0167).
                open_entry = _cache_entry(con, since=date.today())
                index = _search_index(con, open_entry)
                _share_categories(recommend.get(open_entry, con, index))  # 분석 값(근무지·요건)을 미리 읽어 둔다
                _cache_entry(con)
                if index.vec_rows:
                    semantic.embed(["준비"])  # 벡터 색인이 있을 때만 모델을 미리 불러온다.
                _cache_entry(con, since=date.min)
            finally:
                con.close()
        except Exception as e:  # 미리 계산은 실패해도 첫 요청 때 다시 계산한다
            print(f"[warm] 목록 미리 계산 실패: {e}", flush=True)
    semantic.BACKGROUND_LOAD = True
    threading.Thread(target=work, daemon=True).start()


def _search_index(con, entry):
    """목록 캐시와 같은 수명의 검색 색인 (목록이 새로 계산되면 색인도 새로)."""
    if entry.get("search") is None:
        entry["search"] = semantic.Index(con, entry["items"])
    return entry["search"]


def _summaries(items):
    """검색·추천 결과는 목록과 같은 모양으로 (직무 본문 없이)."""
    return {"items": items, "total": len(items)}


@app.get("/api/v1/job-postings/search")
def search(
    q: Annotated[str, Query(min_length=1, max_length=100, description="검색어 (예: AI 백엔드 신입)")],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
):
    """하이브리드 시맨틱 검색: 키워드(BM25)와 다국어 문장 임베딩 검색을 가중 RRF로 합친다. 진행 중 공고 대상."""
    con = _connect()
    try:
        index = _search_index(con, _cache_entry(con, since=date.today()))
    finally:
        con.close()
    return _summaries(index.search(q, limit))


class RecommendConditions(BaseModel):
    """필수 조건. 같은 조건 안은 OR, 조건끼리는 AND. 비우면 그 조건으로 거르지 않는다."""
    model_config = ConfigDict(extra="forbid")
    categories: list[Annotated[str, Field(max_length=30)]] = Field(default=[], max_length=12)
    employmentTypes: list[Literal["신입", "경력", "정규직", "인턴", "계약직"]] = Field(default=[], max_length=5)
    companyTypes: list[Literal["대기업", "공기업", "중견기업", "기타기업"]] = Field(default=[], max_length=4)
    regions: list[Literal[tuple(recommend.REGION_NAMES)]] = Field(default=[], max_length=len(recommend.REGION_NAMES))


class RecommendProfile(BaseModel):
    """관련도 순위에 쓰는 사용자 자료. 요청 처리에만 쓰고 저장하지 않는다."""
    model_config = ConfigDict(extra="forbid")
    skills: list[Annotated[str, Field(max_length=100)]] = Field(default=[], max_length=50)
    keywords: list[Annotated[str, Field(max_length=50)]] = Field(default=[], max_length=20)
    experiences: list[Annotated[str, Field(max_length=4000)]] = Field(default=[], max_length=30)


class RecommendRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conditions: RecommendConditions = RecommendConditions()
    profile: RecommendProfile = RecommendProfile()
    limit: int = Field(default=20, ge=1, le=50)


@app.post("/api/v1/job-postings/recommendations")
def recommendations(body: RecommendRequest):
    """맞춤 공고 추천: 필수 조건을 확인된 위반만 빼고 거른 뒤, 기술·경험과 직무 요건의 관련도로 정렬한다.
    정보가 없는 조건은 빼지 않고 recommendation.needsConfirmation에 적는다. 진행 중 공고 대상."""
    _, result = _recommend(body.conditions.model_dump(), body.profile.model_dump(), body.limit)
    return _json({**result, "notice": ANALYSIS_NOTICE})


def _json(body):
    """이미 JSON으로 바꿀 수 있는 값만 든 큰 응답을 바로 내보낸다.
    dict를 그대로 돌려주면 FastAPI가 값을 하나씩 다시 훑어(로컬 46KB에 3.9ms) 동시 요청이 서로를 기다리게 한다(EXP-0178)."""
    return Response(json.dumps(body, ensure_ascii=False, separators=(",", ":")), media_type="application/json")


# 추천 색인을 다시 확인하는 간격. 요청마다 DB 상태를 세면(표 전체 COUNT·SUM, 로컬 14ms) 추천 계산보다 오래 걸린다(EXP-0178).
# 이 시간 안의 요청은 직전에 확인한 색인을 쓴다. 목록이 바뀐 것은 이 시간만큼 늦게 반영된다.
ENGINE_CHECK_SEC = 5.0


def _engine():
    today, cached = date.today(), recommend.recent
    if not SYNC_REFRESH and cached.get("day") == today and time.monotonic() < cached.get("until", 0.0):
        return cached["engine"]
    con = _connect()
    try:
        entry = _cache_entry(con, since=today)
        # 검색 색인도 새 추천 색인을 만들 때만 계산한다(목록이 바뀐 직후 요청이 기다리지 않게, EXP-0167)
        engine = recommend.get(entry, con, lambda c: _search_index(c, entry), connect=_connect)
    finally:
        con.close()
    _share_categories(engine)
    recommend.recent.update(engine=engine, day=today, until=time.monotonic() + ENGINE_CHECK_SEC)
    return engine


def _recommend(conditions, profile, limit):
    engine = _engine()
    return engine, engine.recommend(conditions, profile, limit)


class ParseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=1000)


# 작업자 토큰 원문은 서버에 두지 않는다. SHA-256 해시만 설정한다 (app/worker_auth.py)
NL_WORKER_TOKEN_SHA256 = worker_auth.configured("NL_WORKER_TOKEN_SHA256")
NL_MODEL_WAIT_SEC = float(os.environ.get("NL_MODEL_WAIT_SEC", "8"))


@app.post("/api/v1/job-postings/recommendations/parse")
def parse_recommendation_query(body: ParseRequest):
    """자연어 질의 → 추천 조건·기술 (S15P31B103-331). 문장은 저장하지 않는다.
    GPU 모델 작업자가 연결돼 있으면 모델 해석을 쓰고, 없거나 늦으면 규칙 해석을 쓴다(source로 구분)."""
    rule = nl_query.parse(body.text)
    model = nl_jobs.clean(nl_jobs.ask(body.text, NL_MODEL_WAIT_SEC)) if NL_WORKER_TOKEN_SHA256 else None
    if model is None:
        reason = "model_not_configured" if not NL_WORKER_TOKEN_SHA256 else (
            "worker_offline" if not nl_jobs.worker_alive() else "model_timeout_or_invalid")
        return {**rule, "fallbackReason": reason}
    # 규칙이 찾은 칸은 규칙 값, 규칙이 비운 칸만 모델 값을 쓴다(EXP-0165: 두 평가 세트 모두 가장 높음).
    # 규칙은 명시 단어에 정밀하고, 모델은 간접 표현("병원에서 환자 돌보는 일")을 보완한다. 기술은 둘을 합친다.
    conditions = {key: rule["conditions"][key] or values for key, values in model["conditions"].items()}
    skills = list(dict.fromkeys([*model["skills"], *rule["profile"]["skills"]]))[:20]
    return {"conditions": conditions, "profile": {**rule["profile"], "skills": skills}, "source": "model"}


RERANK_WAIT_SEC = float(os.environ.get("RERANK_WAIT_SEC", "15"))
# 판단·근거 문장을 기다리는 최대 초. 순위는 이미 화면에 있고 설명은 뒤에서 채우므로 순위보다 오래 기다려도 된다.
# 여러 명이 한꺼번에 누르면 8B가 설명을 차례로 쓰는 데 수십 초가 걸린다(100명·상위 10개에 약 20초, EXP-0178).
EXPLAIN_WAIT_SEC = float(os.environ.get("EXPLAIN_WAIT_SEC", "45"))
# 모델에 동시에 맡길 수 있는 요청 수. 넘으면 기다리지 않고 기존 순서(또는 설명 없음)로 답한다(EXP-0174).
# 순위 요청은 점수만 받아 가볍다(EXP-0176). 판단·근거는 순위가 나온 뒤 따로 받는다.
# 상한은 "대기 시간 안에 GPU가 끝낼 수 있는 수"로 둔다. 그보다 많이 받으면 늦게 온 사람은 기다리기만 하고 결과를 못 받는다(EXP-0178).
RERANK_MAX_INFLIGHT = int(os.environ.get("RERANK_MAX_INFLIGHT", "128"))
EXPLAIN_MAX_INFLIGHT = int(os.environ.get("EXPLAIN_MAX_INFLIGHT", "128"))


class _Gate:
    """동시에 모델을 기다리는 요청 수의 상한."""

    def __init__(self):
        self.lock, self.count = threading.Lock(), 0

    def enter(self, limit):
        with self.lock:
            if self.count >= limit:
                return False
            self.count += 1
            return True

    def leave(self):
        with self.lock:
            self.count -= 1


_rerank_gate, _explain_gate = _Gate(), _Gate()


@app.post("/api/v1/job-postings/recommendations/rerank")
def rerank_recommendations(body: RecommendRequest):
    """AI 정밀 추천 (S15P31B103-348, EXP-0170): 같은 조건의 추천 상위 30개를 GPU 작업자의 8B 모델이 다시 판정해
    순위를 바꾼다. 구직자 자료는 요청 처리에만 쓰고 저장하지 않는다. 작업자가 없거나 늦으면 기존 순위를 그대로 준다."""
    conditions, profile = body.conditions.model_dump(), body.profile.model_dump()
    engine, result = _recommend(conditions, profile, max(body.limit, rerank.CANDIDATES))
    ranked, rest, info = _rerank_judge(conditions, profile, result["items"], engine)
    items = (ranked + rest)[: body.limit]
    return {**result, "items": items, "total": len(items), "counts": {**result["counts"], "returned": len(items)},
            "rerank": info, "notice": ANALYSIS_NOTICE}


def _rerank_judge(conditions, profile, items, engine, explain=None):
    """추천 결과 items의 앞쪽 후보를 GPU 작업자에게 맡겨 (다시 정렬한 후보, 나머지, 판정 정보)를 돌려준다.
    모델을 쓸 수 없으면 후보를 기존 순서 그대로 돌려준다. explain=0이면 점수만 받는다."""
    judged, reason, started = None, None, time.monotonic()
    pool, rest = items[:rerank.CANDIDATES], items[rerank.CANDIDATES:]
    if not NL_WORKER_TOKEN_SHA256:
        reason = "model_not_configured"
    elif len(pool) < 2:
        reason = "too_few_candidates"
    elif not _rerank_gate.enter(RERANK_MAX_INFLIGHT):
        reason = "busy"
    else:
        try:
            texts = [rerank.posting_text(item, engine.fact_of) for item in pool]
            got = nl_jobs.ask_rerank(rerank.seeker_text(conditions, profile), texts, RERANK_WAIT_SEC, explain)
        finally:
            _rerank_gate.leave()
        judged = rerank.clean(got, len(pool))
        if judged is None:
            reason = "worker_offline" if got is None and not nl_jobs.worker_alive("rerank") else "model_timeout_or_invalid"
    if judged is None:
        return pool, rest, {"source": "none", "fallbackReason": reason}
    pool = rerank.apply(pool, judged, texts)
    return pool, rest, {"source": "model", "candidates": len(pool), "seconds": round(time.monotonic() - started, 2)}


class RerankCandidate(BaseModel):
    """화면이 이미 받은 추천 공고 하나. 요약을 만드는 데 필요한 칸만 읽고 나머지는 버린다."""
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=200)
    companyName: str | None = Field(default=None, max_length=300)
    companyType: str | None = Field(default=None, max_length=40)
    title: str | None = Field(default=None, max_length=500)
    positions: list[dict] = Field(default=[], max_length=200)
    recommendation: dict = Field(default={})


class RerankScoresRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    conditions: RecommendConditions = RecommendConditions()
    profile: RecommendProfile = RecommendProfile()
    candidates: list[RerankCandidate] = Field(min_length=1, max_length=rerank.CANDIDATES)


def _text(value, limit):
    return value[:limit] if isinstance(value, str) else None


def _candidate_item(candidate):
    """화면이 보낸 값은 신뢰하지 않는다. 글자 수·개수를 자르고 정해진 모양으로만 남긴다.
    분석 값(자격요건 등)은 화면 값이 아니라 서버의 행 번호(rowId) 조회로 채운다."""
    rec = candidate.recommendation
    positions = [{"id": _text(p.get("id"), 200), "employmentTypes": [x for x in (p.get("employmentTypes") or [])[:8]
                                                                     if isinstance(x, str) and len(x) <= 20]}
                 for p in candidate.positions if isinstance(p, dict)]
    matched = [{"id": _text(p.get("id"), 200), "rowId": p.get("rowId") if type(p.get("rowId")) is int else None,
                "name": _text(p.get("name"), 300), "category": _text(p.get("category"), 30),
                "location": _text(p.get("location"), 300)}
               for p in (rec.get("positions") if isinstance(rec.get("positions"), list) else [])[:5] if isinstance(p, dict)]
    ai = rec.get("ai") if isinstance(rec.get("ai"), dict) else {}
    score = ai.get("score")
    score = score if isinstance(score, (int, float)) and not isinstance(score, bool) and 0 <= score <= 10 else None
    return {"id": candidate.id, "companyName": candidate.companyName, "companyType": candidate.companyType,
            "title": candidate.title, "positions": positions, "aiScore": score,
            "recommendation": {"positions": matched, "keywordMatched": rec.get("keywordMatched") is True}}


@app.post("/api/v1/job-postings/recommendations/rerank-scores")
def rerank_scores(body: RerankScoresRequest):
    """AI 정밀 추천의 순위 (EXP-0176): 화면이 이미 받은 추천 후보를 그대로 보내면 다시 정한 순서와 점수만 돌려준다.
    추천을 다시 계산하지 않고 모델도 점수만 만들어, 여러 명이 함께 눌러도 순위가 늦어지지 않는다.
    판단·근거 문장은 순위가 나온 뒤 rerank-explain으로 따로 받는다. 구직자 자료와 후보는 요청 처리에만 쓴다.
    응답 items는 다시 정한 순서의 {id, ai}이고, 모델을 쓸 수 없으면 비어 있다(화면은 지금 순서를 유지한다)."""
    conditions, profile = body.conditions.model_dump(), body.profile.model_dump()
    items = _unique_items(body.candidates)
    ranked, rest, info = _rerank_judge(conditions, profile, items, _engine(), explain=0)
    if info["source"] != "model":
        return {"items": [], "rerank": info, "notice": ANALYSIS_NOTICE}
    return {"items": [{"id": item["id"], "ai": item["recommendation"].get("ai")} for item in ranked + rest],
            "rerank": info, "notice": ANALYSIS_NOTICE}


def _unique_items(candidates):
    seen, items = set(), []
    for candidate in candidates:
        if candidate.id not in seen:
            seen.add(candidate.id)
            items.append(_candidate_item(candidate))
    return items


@app.post("/api/v1/job-postings/recommendations/rerank-explain")
def rerank_explain(body: RerankScoresRequest):
    """AI 정밀 추천의 판단·근거 (EXP-0176): 순위가 나온 뒤 화면에 보이는 공고를 보내면 공고별 판단 문장과 근거를 돌려준다.
    순위 요청보다 뒤에 처리되므로 사람이 많으면 조금 늦게 오지만, 순위는 늦어지지 않는다.
    화면에 보이는 점수(recommendation.ai.score)를 함께 보내면 문장이 그 점수와 어긋나지 않게 쓴다(EXP-0178).
    근거가 공고 요약에 글자 그대로 있는 공고만 items에 들어간다. 모델을 쓸 수 없으면 items가 비어 있다."""
    conditions, profile = body.conditions.model_dump(), body.profile.model_dump()
    items, reason, judged = _unique_items(body.candidates), None, None
    if not NL_WORKER_TOKEN_SHA256:
        reason = "model_not_configured"
    elif not _explain_gate.enter(EXPLAIN_MAX_INFLIGHT):
        reason = "busy"
    else:
        try:
            engine = _engine()
            texts = [rerank.posting_text(item, engine.fact_of) for item in items]
            got = nl_jobs.ask_explain(rerank.seeker_text(conditions, profile), texts, EXPLAIN_WAIT_SEC,
                                      [item["aiScore"] for item in items])
        finally:
            _explain_gate.leave()
        judged = rerank.clean(got, len(items))
        if judged is None:
            reason = "worker_offline" if got is None and not nl_jobs.worker_alive("explain") else "model_timeout_or_invalid"
    if judged is None:
        return {"items": [], "explain": {"source": "none", "fallbackReason": reason}}
    return {"items": rerank.explanations(items, judged, texts), "explain": {"source": "model", "candidates": len(items)}}


def _nl_worker(request: Request):
    if not worker_auth.check(NL_WORKER_TOKEN_SHA256, request.headers.get("x-nl-worker-token", "")):
        raise HTTPException(404, detail="Not Found")  # 설정·토큰이 맞지 않으면 경로 존재도 알리지 않는다


def _worker_job(job):
    if job["kind"] in ("rerank", "explain"):
        out = {"id": job["id"], "kind": job["kind"], "seeker": job["seeker"], "postings": job["postings"]}
        if job["kind"] == "rerank":
            out["float"] = True               # 이 서버는 0~10 실수 점수도 받는다(작은 리랭커, EXP-0178)
        if "explain" in job:
            out["explain"] = job["explain"]   # 0이면 점수만 만든다
        if "scores" in job:
            out["scores"] = job["scores"]     # 설명 일감: 화면에 이미 보이는 점수
        return out
    return {"id": job["id"], "kind": "parse", "text": job["text"], "allowed": nl_jobs.ALLOWED}


@app.get("/api/v1/nl-worker/next")
def nl_worker_next(request: Request, wait: Annotated[int, Query(ge=0, le=25)] = 20,
                   kinds: Annotated[str, Query(max_length=60)] = "parse",
                   batch: Annotated[int, Query(ge=1, le=16)] = 1):
    """GPU 작업자의 long poll. 일감이 없으면 204.
    kinds: 작업자가 처리할 수 있는 일감 종류(쉼표 구분). 알리지 않는 이전 작업자는 문장 해석(parse)만 받는다.
    batch: 2 이상이면 쌓여 있는 일감을 그 수까지 `{"jobs": [...]}`로 함께 준다. 알리지 않으면 이전처럼 일감 하나를 준다."""
    _nl_worker(request)
    accepted = tuple(kind for kind in nl_jobs.KINDS if kind in kinds.split(",")) or ("parse",)
    jobs = nl_jobs.next_jobs(wait, accepted, batch)
    if not jobs:
        return Response(status_code=204)
    if batch > 1:
        return {"jobs": [_worker_job(job) for job in jobs]}
    return _worker_job(jobs[0])


class WorkerResult(BaseModel):
    model_config = ConfigDict(extra="ignore")
    conditions: dict = Field(default_factory=dict)
    profile: dict = Field(default_factory=dict)
    scores: list[dict] = Field(default_factory=list, max_length=60)   # rerank 결과: 후보 순서대로 {score, reason, evidence}


@app.post("/api/v1/nl-worker/results/{job_id}")
def nl_worker_result(job_id: Annotated[str, Field(max_length=20)], body: WorkerResult, request: Request):
    _nl_worker(request)
    nl_jobs.submit(job_id, body.model_dump())
    return {"ok": True}


# 매일 새 공고 분석: GPU 작업자가 분석이 없는 공고를 받아 가고 결과를 돌려준다 (S15P31B103-332, ADR-0148)
POSTING_ANALYSIS_WORKER_TOKEN_SHA256 = worker_auth.configured("POSTING_ANALYSIS_WORKER_TOKEN_SHA256")
ANALYSIS_RESULT_MAX_BYTES = 4 * 1024 * 1024


def _analysis_worker(request: Request):
    """본문 검사(422)보다 먼저 인증한다. 토큰이 틀리면 경로 존재도 알리지 않는다(404)."""
    if not worker_auth.check(POSTING_ANALYSIS_WORKER_TOKEN_SHA256, request.headers.get("x-analysis-worker-token", "")):
        raise HTTPException(404, detail="Not Found")
    if int(request.headers.get("content-length") or 0) > ANALYSIS_RESULT_MAX_BYTES:
        raise HTTPException(413, detail="결과 묶음이 너무 큽니다.")


@app.get("/api/v1/analysis-worker/pending", dependencies=[Depends(_analysis_worker)])
def analysis_worker_pending(limit: Annotated[int, Query(ge=1, le=500)] = 100,
                            reanalyze: Annotated[list[Annotated[str, Field(pattern=r"^v\d+(\.\d+){0,2}$")]],
                                                 Query(max_length=5)] = []):
    """분석이 필요한 진행 중 직무 공고(최근 공고 먼저). 공고 원문은 주지 않는다(작업자는 공개 상세 API로 읽는다)."""
    try:
        central = analysis_worker.central_ok_keys()
    except central_analysis.AnalysisUnavailable as exc:
        raise HTTPException(503, detail={"code": exc.code}, headers={"Retry-After": "300"}) from None
    con = _connect()
    try:
        items, total, kinds = analysis_worker.pending(con, _cache_entry(con, since=date.today())["items"], central, limit,
                                                      reanalyze=reanalyze)
        return {"items": items, "total": total, **kinds, **analysis_worker.summary(con)}
    finally:
        con.close()


class AnalysisResultItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rowId: int = Field(ge=1)
    url: str = Field(min_length=1, max_length=2000)
    status: Literal["ok", "failed"]
    inputMode: Literal["text", "image"] | None = None
    label: dict | None = None
    error: str | None = Field(default=None, max_length=200)
    analyzedAt: str | None = Field(default=None, max_length=40)


class AnalysisResults(BaseModel):
    model_config = ConfigDict(extra="forbid")
    run: str = Field(pattern=r"^[A-Za-z0-9._:-]{1,64}$")
    model: str = Field(min_length=1, max_length=200)
    promptVersion: str | None = Field(default=None, max_length=100)
    postprocessVersion: str | None = Field(default=None, max_length=40)
    items: list[AnalysisResultItem] = Field(min_length=1, max_length=50)


@app.post("/api/v1/analysis-worker/results", dependencies=[Depends(_analysis_worker)])
def analysis_worker_results(body: AnalysisResults):
    """결과를 개발 수집 DB에 넣는다. 저장 기준은 app/analysis_worker.py의 store를 따른다."""
    con = _connect()
    try:
        return analysis_worker.store(con, body.run, body.model, body.promptVersion, body.postprocessVersion,
                                     [it.model_dump() for it in body.items])
    except sqlite3.OperationalError as exc:
        if "locked" in str(exc) or "busy" in str(exc):
            raise HTTPException(503, detail={"code": "ANALYSIS_STORE_BUSY"}, headers={"Retry-After": "30"}) from None
        raise
    finally:
        con.close()


@app.get("/api/v1/job-postings/{posting_id}/similar")
def similar(posting_id: str, limit: Annotated[int, Query(ge=1, le=30)] = 10):
    """비슷한 공고 추천: 이 공고 직무들의 임베딩 평균과 가까운 다른 회사 공고."""
    con = _connect()
    try:
        entry = _cache_entry(con, since=date.today())
        posting = _find(entry, posting_id)
        if posting is None:
            raise HTTPException(404, detail="진행 중 공고에서 찾을 수 없습니다.")
        index = _search_index(con, entry)
    finally:
        con.close()
    return _summaries(index.similar(posting, limit))


ANALYSIS_NOTICE = ("개발용 미리보기: GPU 묶음 분석의 검수 전 모델 결과다. 어댑터 검증·게시 판정(ADR-0037·0045)을 거치지 않았고 "
                   "known은 검증 완료가 아니다.")


@app.get("/api/v1/job-postings/{posting_id}/analysis")
def posting_analysis(posting_id: str):
    """공고 분석 모델 결과(posting-extract.v3)를 직무 공고별로 준다. 아직 분석하지 않은 공고는 status=pending."""
    try:
        con = sqlite3.connect(f"{DB_PATH.resolve().as_uri()}?mode=ro", uri=True, timeout=2)
    except sqlite3.Error:
        raise HTTPException(503, detail={"code": "ANALYSIS_LOCAL_SOURCE_UNAVAILABLE",
                                        "message": "공고 저장소를 조회할 수 없습니다."},
                            headers={"Retry-After": "5"}) from None
    try:
        con.execute("BEGIN")
        if not con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='posting_groups'").fetchone():
            raise sqlite3.OperationalError("목록 묶기 준비 전")
        item = _find(_cache_entry(con, since=date.min), posting_id)
        if item is None:
            raise HTTPException(404, detail="공고를 찾을 수 없습니다.")
        ids = [pos["rowId"] for pos in item["positions"]]
        local_rows = [dict(zip(("id", "source", "source_id", "url"), row)) for row in con.execute(
            f"SELECT id,source,source_id,url FROM postings WHERE id IN ({','.join('?' for _ in ids)})", ids)]
        # 갱신 전 목록 캐시와 현재 행의 ID가 재사용돼도 다른 공고 분석을 붙이지 않는다.
        position_ids = {pos["rowId"]: pos["id"] for pos in item["positions"]}
        local_rows = [row for row in local_rows
                      if position_ids[row["id"]] == f"{row['source']}-{row['source_id']}-1"]
        local_found = analysis_lookup.local_results(con, local_rows)  # GPU 작업자가 넣은 개발 DB 분석 (ADR-0148)
    except sqlite3.Error:
        raise HTTPException(503, detail={"code": "ANALYSIS_LOCAL_SOURCE_UNAVAILABLE",
                                        "message": "공고 저장소의 조회 준비가 완료되지 않았습니다."},
                            headers={"Retry-After": "5"}) from None
    finally:
        con.close()
    try:
        found = analysis_lookup.read(local_found, local_rows)
    except central_analysis.AnalysisUnavailable as exc:
        raise HTTPException(503, detail={"code": exc.code, "message": "분석 저장소를 조회할 수 없습니다. 잠시 후 다시 시도하세요."},
                            headers={"Retry-After": "5"}) from None
    pending = {"status": "pending", "label": None, "lookupState": "local_posting_changed",
               "inputMatchesPosting": None, "inputSnapshotVerified": False, "publicationAllowed": False}
    return {
        "postingId": item["id"],
        "notice": ANALYSIS_NOTICE,
        "analysisSource": "local+central_mysql" if local_found else "central_mysql",
        "positions": [{"positionId": pos["id"], "rowId": pos["rowId"], **found.get(pos["rowId"], pending)}
                      for pos in item["positions"]],
    }


@app.get("/api/v1/job-postings/sources")
def sources():
    """출처별 마지막 수집 결과. 0건·실패를 화면에서 확인할 수 있게 한다."""
    con = _connect()
    try:
        rows = con.execute(
            "SELECT source, finished, fetched, errors FROM runs"
            " WHERE id IN (SELECT MAX(id) FROM runs GROUP BY source) ORDER BY source"
        ).fetchall()
        counts = dict(con.execute("SELECT source, COUNT(*) FROM postings GROUP BY source").fetchall())
    finally:
        con.close()
    # 이전 수집 오류의 note에도 인증 URL이 남아 있을 수 있다. 공개 응답에서는 읽거나 반환하지 않는다.
    return {"items": [{"source": s, "lastRunAt": f, "fetched": n, "errors": e, "note": None,
                       "stored": counts.get(s, 0)} for s, f, n, e in rows]}


@app.get("/api/v1/job-postings/{posting_id}")
def job_posting(posting_id: str, request: Request):
    """공고 한 건. /sources보다 뒤에 둬야 경로가 겹치지 않는다. 웹 상세 화면이 정적 export라 id로 다시 받아 그린다. 지난 공고도 찾을 수 있게 기간 제한이 없다."""
    con = _connect()
    try:
        item = _find(_cache_entry(con, since=date.min), posting_id)
        if item is None:
            raise HTTPException(404, detail="공고를 찾을 수 없습니다.")
        # 캐시된 목록에 본문이 섞이지 않도록 복사본에 붙인다
        item = copy.deepcopy(item)
        _attach_content(con, item, str(request.base_url))
    finally:
        con.close()
    return item


def _find(entry, posting_id):
    """공고 id(또는 한 공고로 묶이기 전 직무 공고 id)로 바로 찾는다. 처음 찾을 때 색인을 만든다."""
    if entry["by_id"] is None:
        index = {}
        for it in entry["items"]:
            index[it["id"]] = it
            for pos in it["positions"]:
                index.setdefault(pos["id"].removesuffix("-1"), it)
        entry["by_id"] = index
    return entry["by_id"].get(posting_id)


def _attach_content(con, item, base_url="/"):
    """저장된 원문을 즉시 붙인다. 수집은 별도 작업자가 처리하며 조회는 기다리지 않는다."""
    positions = item["positions"]
    stored, delivery = read_content(con, [pos["rowId"] for pos in positions], _content_worker)
    questions = details.get_questions(con, [pos["rowId"] for pos in positions])
    for pos in positions:
        status, html = stored.get(pos["rowId"], ("pending", None))
        pos["contentStatus"] = status
        pos["contentDelivery"] = delivery[pos["rowId"]]
        # 수 MB 원문 이미지는 이 서버가 줄여 보낸다 (누르면 원본)
        pos["content"] = images.rewrite(con, details.slim(html), base_url) if status == "ok" else None
        if FORMAT_ENABLED:
            pos["formatUrl"] = f"/api/v1/posting-formats/{pos['rowId']}"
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


@app.get("/api/v1/images/{key}.jpg")
def posting_image_small(key: str):
    """원문 이미지 축소본 (폭 1080px JPEG). 처음 요청 때 원본을 받아 줄여 두고 이후 바로 보낸다.
    줄이지 못하면(원본 서버 오류·지원하지 않는 형식) 원본 주소로 넘긴다."""
    con = _connect()
    try:
        try:
            path = images.cached_file(con, key)
        except Exception as e:  # 원본 서버 오류·이미지 형식 문제 → 원본을 그대로 쓰게 한다
            url = images.original_url(con, key)
            print(f"[images] {key} 축소 실패: {str(e)[:120]}", flush=True)
            if url:
                return RedirectResponse(url, status_code=302)
            raise HTTPException(404, detail="이미지를 찾을 수 없습니다.") from e
    finally:
        con.close()
    if path is None:
        raise HTTPException(404, detail="이미지를 찾을 수 없습니다.")
    return FileResponse(path, media_type="image/jpeg", headers={"Cache-Control": "public, max-age=2592000, immutable"})
