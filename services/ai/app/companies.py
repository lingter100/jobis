"""금융위원회 공개 기업정보 조회. 인증키와 원본 오류는 클라이언트에 전달하지 않는다."""

import asyncio
import re
import time
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Query

from app.company_directory import DIRECTORY, EMPLOYERS
from collector.config import load_env

router = APIRouter(prefix="/api/v1/companies", tags=["기업정보"])
API_URL = "https://apis.data.go.kr/1160100/service/GetCorpBasicInfoService_V2/getCorpOutline_V2"
_cache: dict = {}
_lock = asyncio.Lock()
SEARCH_PAGE_SIZE = 24


def _name_key(value):
    key = re.sub(r"주식회사|\(주\)|㈜|\s", "", value).casefold()
    # 초기 탐색 목록에서 식별자를 확인한 기업의 한글·영문 브랜드 표기만 연결한다.
    return {
        "엘지전자": "lg전자",
        "엘지화학": "lg화학",
        "엘지이노텍": "lg이노텍",
        "에스케이하이닉스": "sk하이닉스",
        "케이티": "kt",
        "케이비국민은행": "kb국민은행",
        "국민은행": "kb국민은행",
        "삼성에스디에스": "삼성sds",
        "씨제이제일제당": "cj제일제당",
    }.get(key, key)


def _employer_result(result):
    # 기업명 유사도 대신 확인한 실제 고용주 법인 식별자로 매장·과거 동명 법인을 제외한다.
    items = [company for company in result["items"] if company["id"] in EMPLOYERS]
    return {**result, "items": items, "total": len(items)}


def _directory_company(company_id, display_name):
    """제공기관 인증키가 없을 때 쓰는 이름만 있는 항목. 기업 기본정보는 비워 둔다(추측해 채우지 않는다)."""
    return {
        "id": company_id,
        "displayName": display_name,
        "name": display_name,
        "englishName": None,
        "ceo": None,
        "industry": None,
        "establishedAt": None,
        "address": None,
        "website": None,
        "employees": None,
        "tenure": None,
        "phone": None,
        "dartCode": None,
        "business": None,
        "market": None,
        "updatedAt": None,
        "source": "Jobis 탐색 목록 (기업 기본정보 연결 전)",
    }


def _directory_search(keyword):
    """인증키 없이도 탐색 목록 안에서는 이름으로 찾을 수 있게 한다."""
    wanted = _name_key(keyword)
    items = [_directory_company(company_id, name) for company_id, name in DIRECTORY if wanted in _name_key(name)]
    return {"items": items, "total": len(items), "truncated": False, "detailsUnavailable": True}


def _text(row, key):
    return str(row.get(key) or "").strip() or None


def _company(row):
    website = _text(row, "enpHmpgUrl")
    if website and ":" in website and not website.startswith(("http://", "https://")):
        website = None
    if website and not website.startswith(("http://", "https://")):
        website = "https://" + website
    if website and (urlsplit(website).scheme not in ("http", "https") or not urlsplit(website).hostname):
        website = None
    employees = _text(row, "enpEmpeCnt")
    return {
        "id": _text(row, "crno"),
        "name": _text(row, "corpNm"),
        "englishName": _text(row, "corpEnsnNm"),
        "ceo": _text(row, "enpRprFnm"),
        "industry": _text(row, "sicNm"),
        "establishedAt": _text(row, "enpEstbDt"),
        "address": " ".join(filter(None, [_text(row, "enpBsadr"), _text(row, "enpDtadr")])) or None,
        "website": website,
        "employees": int(employees) if employees and employees.isdigit() and int(employees) > 0 else None,
        "tenure": _text(row, "empeAvgCnwkTermCtt"),
        "phone": _text(row, "enpTlno"),
        "dartCode": _text(row, "fssCorpUnqNo"),
        "business": _text(row, "enpMainBizNm"),
        "market": _text(row, "corpRegMrktDcdNm"),
        "updatedAt": _text(row, "lastOpegDt"),
        "source": "금융위원회 기업기본정보",
    }


@router.get("")
async def companies(keyword: str = Query(min_length=2, max_length=60), page: int = Query(default=1, ge=1, le=1000)):
    keyword = keyword.strip()
    if len(keyword) < 2:
        raise HTTPException(422, "기업명을 두 글자 이상 입력해 주세요.")
    key = load_env().get("FSC_API_KEY", "").strip().strip("\"'")
    if not key:
        # 인증키가 없는 환경에서도 화면이 오류로 막히지 않게, 탐색 목록의 이름 검색만 제공한다.
        return _page(_directory_search(keyword), page)
    cache_key = keyword
    async with _lock:
        cached = _cache.get(cache_key)
        if cached and cached[0] > time.monotonic():
            return _page(_employer_result(cached[1]), page)
        try:
            async with httpx.AsyncClient(timeout=20, follow_redirects=False) as client:
                response = await client.get(
                    API_URL,
                    params={
                        "serviceKey": key,
                        "numOfRows": 1000,
                        "pageNo": 1,
                        "resultType": "json",
                        "corpNm": keyword,
                    },
                )
                response.raise_for_status()
                data = response.json()["response"]
        except (httpx.HTTPError, ValueError, KeyError, TypeError):
            raise HTTPException(502, "기업정보 제공기관에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.") from None
        header = data.get("header", {})
        if header.get("resultCode") != "00":
            raise HTTPException(502, "기업정보 제공기관에서 조회를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.")
        body = data.get("body", {})
        rows = (body.get("items") or {}).get("item") or []
        if isinstance(rows, dict):
            rows = [rows]
        # 원본은 같은 법인의 과거 이력도 돌려준다. 갱신일이 가장 최신인 행만 선택한다.
        latest = {}
        for row in rows:
            if not row.get("crno") or not row.get("corpNm"):
                continue
            company = _company(row)
            previous = latest.get(company["id"])
            if previous is None or (company["updatedAt"] or "") > (previous["updatedAt"] or ""):
                latest[company["id"]] = company

        # 제공기관 이름 조회는 대소문자나 법인명 표기에 따라 결과를 누락할 수 있다.
        # 확인된 고용주는 같은 이름 표기로 판정되면 법인등록번호로 한 번 더 조회한다.
        if not any(company_id in EMPLOYERS for company_id in latest):
            wanted = _name_key(keyword)
            verified_id = next(
                (company_id for company_id, name in EMPLOYERS.items() if _name_key(name) == wanted),
                None,
            )
            if verified_id:
                verified_rows, _ = await _provider_rows("getCorpOutline_V2", verified_id, key)
                if verified_rows:
                    newest = max(
                        verified_rows,
                        key=lambda row: (row.get("lastOpegDt") or "", row.get("fstOpegDt") or ""),
                    )
                    latest[verified_id] = _company(newest)

        items = sorted(
            latest.values(),
            key=lambda item: (_name_key(item["name"]) != _name_key(keyword), item["name"]),
        )
        result = {"items": items, "total": len(items), "truncated": int(body.get("totalCount") or 0) > 1000}
        # 검색어가 계속 늘어나도 메모리를 제한한다. 원본·개인정보를 디스크에 저장하지 않는다.
        if len(_cache) >= 100:
            _cache.clear()
        _cache[cache_key] = (time.monotonic() + 3600, result)
        return _page(_employer_result(result), page)


def _page(result, page):
    return {
        **result,
        "items": result["items"][(page - 1) * SEARCH_PAGE_SIZE : page * SEARCH_PAGE_SIZE],
        "page": page,
        "pageSize": SEARCH_PAGE_SIZE,
    }


@router.get("/discover")
async def discover_companies(page: int = Query(default=1, ge=1, le=1)):
    key = load_env().get("FSC_API_KEY", "").strip().strip("\"'")
    if not key:
        # 인증키가 없으면 이름만 있는 탐색 목록을 돌려준다. 기본정보·상세는 인증키가 있어야 한다.
        items = [_directory_company(company_id, name) for company_id, name in DIRECTORY]
        return {
            "items": items,
            "quickItems": items[:8],
            "total": len(items),
            "page": page,
            "pageSize": len(DIRECTORY),
            "truncated": False,
            "unavailableCount": 0,
            "detailsUnavailable": True,
        }
    selected = DIRECTORY
    requested = dict(selected)
    semaphore = asyncio.Semaphore(4)

    async def load(company_id, display_name):
        async with semaphore:
            cache_key = ("overview", company_id)
            cached = _cache.get(cache_key)
            if cached and cached[0] > time.monotonic():
                return {**cached[1], "displayName": display_name}
            rows, _ = await _provider_rows("getCorpOutline_V2", company_id, key)
            if not rows:
                raise ValueError("No company")
            latest = max(rows, key=lambda row: (row.get("lastOpegDt") or "", row.get("fstOpegDt") or ""))
            company = _company(latest)
            if len(_cache) >= 100:
                _cache.clear()
            _cache[cache_key] = (time.monotonic() + 3600, company)
            return {**company, "displayName": display_name}

    tasks = [asyncio.create_task(load(company_id, label)) for company_id, label in requested.items()]
    done, pending = await asyncio.wait(tasks, timeout=18)
    for task in pending:
        task.cancel()
    await asyncio.gather(*pending, return_exceptions=True)
    loaded = {}
    for task in done:
        if task.exception() is None:
            company = task.result()
            loaded[company["id"]] = company
    if not loaded:
        raise HTTPException(502, "기업 목록을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.")
    return {
        "items": [loaded[company_id] for company_id, _ in selected if company_id in loaded],
        "quickItems": [loaded[company_id] for company_id, _ in selected[:8] if company_id in loaded],
        "total": len(selected),
        "page": page,
        "pageSize": len(DIRECTORY),
        "truncated": False,
        "unavailableCount": sum(company_id not in loaded for company_id, _ in selected),
    }


async def _provider_rows(endpoint, company_id, key):
    try:
        async with httpx.AsyncClient(timeout=20) as client:
            response = await client.get(
                API_URL.rsplit("/", 1)[0] + "/" + endpoint,
                params={
                    "serviceKey": key,
                    "numOfRows": 1000,
                    "pageNo": 1,
                    "resultType": "json",
                    "crno": company_id,
                },
            )
            response.raise_for_status()
            data = response.json()["response"]
            if data["header"]["resultCode"] != "00":
                raise ValueError()
            body = data.get("body") or {}
            rows = (body.get("items") or {}).get("item") or []
            if isinstance(rows, dict):
                rows = [rows]
            return [row for row in rows if str(row.get("crno")) == company_id], int(body.get("totalCount") or 0)
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError):
        raise HTTPException(502, "기업 상세자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.") from None


@router.get("/{company_id}/insights")
async def company_insights(company_id: str):
    if not re.fullmatch(r"\d{13}", company_id):
        raise HTTPException(422, "올바른 법인등록번호가 필요합니다.")
    key = load_env().get("FSC_API_KEY", "").strip().strip("\"'")
    if not key:
        raise HTTPException(503, "기업정보 서비스가 아직 준비되지 않았습니다.")
    cache_key = ("insights", company_id)
    cached = _cache.get(cache_key)
    if cached and cached[0] > time.monotonic():
        return cached[1]
    overview, subsidiaries = await asyncio.gather(
        _provider_rows("getCorpOutline_V2", company_id, key),
        _provider_rows("getConsSubsComp_V2", company_id, key),
        return_exceptions=True,
    )
    if isinstance(overview, Exception):
        raise HTTPException(502, "기업 상세자료를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.")
    records = sorted(
        overview[0], key=lambda row: (row.get("lastOpegDt") or "", row.get("fstOpegDt") or ""), reverse=True
    )
    if not records:
        raise HTTPException(404, "기업 상세자료가 없습니다.")
    history, seen = [], set()
    for row in records:
        company = _company(row)
        signature = (company["updatedAt"], company["employees"], company["industry"], company["business"])
        if signature not in seen:
            seen.add(signature)
            history.append(
                {
                    "date": company["updatedAt"],
                    "employees": company["employees"],
                    "industry": company["industry"],
                    "business": company["business"],
                }
            )
    subsidiary_error = isinstance(subsidiaries, Exception)
    rows, total = ([], 0) if subsidiary_error else subsidiaries
    latest_date = max((str(row.get("basDt") or "") for row in rows), default=None)
    unique = {}
    for row in rows:
        if str(row.get("basDt") or "") != latest_date:
            continue
        name = _text(row, "sbrdEnpNm")
        if name:
            unique[name] = {
                "name": name,
                "business": _text(row, "sbrdEnpMainBizCtt"),
                "address": _text(row, "sbrdEnpadr"),
            }
    result = {
        "company": _company(records[0]),
        "history": history[:12],
        "subsidiaries": list(unique.values()),
        "subsidiariesDate": latest_date,
        "subsidiariesUnavailable": subsidiary_error,
        "subsidiariesTruncated": total > 1000,
    }
    if len(_cache) >= 100:
        _cache.clear()
    _cache[cache_key] = (time.monotonic() + 3600, result)
    return result
