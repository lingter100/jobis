"""기존 공식 기업정보에서 단일 법인의 최신 홈페이지만 자동 연결한다."""
import json
import time
from pathlib import Path

import httpx

from . import company_logos as logos
from . import db, net
from .config import load_env

REGISTRY = Path(__file__).with_name("employer_registry.json")


def key(name):
    from app.job_postings import clean_company
    return logos.name_key(clean_company(name))


def registry():
    rows = json.loads(REGISTRY.read_text(encoding="utf-8-sig"))
    return {key(name): row for row in rows for name in [row["name"], *row.get("aliases", [])]}


def lookup(name):
    """키·원본 개인정보·오류 URL은 반환/기록하지 않는다."""
    from app.companies import API_URL, _company
    secret = load_env().get("FSC_API_KEY", "").strip().strip("\"'")
    if not secret:
        return {"status": "unconfigured"}
    if not 2 <= len(name) <= 60:
        return {"status": "unavailable"}
    try:
        net.throttle(API_URL)
        with httpx.Client(timeout=12, trust_env=False, follow_redirects=False) as client:
            response = client.get(API_URL, params={"serviceKey": secret, "numOfRows":1000, "pageNo":1, "resultType":"json", "corpNm":name})
            response.raise_for_status()
            data = response.json()["response"]
        if data.get("header", {}).get("resultCode") != "00":
            raise ValueError()
        body = data.get("body") or {}
        if int(body.get("totalCount") or 0) > 1000:
            return {"status": "truncated"}
        rows = (body.get("items") or {}).get("item") or []
        rows = [rows] if isinstance(rows, dict) else rows
        latest = {}
        for row in rows:
            if not isinstance(row, dict) or not row.get("crno") or key(row.get("corpNm", "")) != key(name):
                continue
            company = _company(row)
            old = latest.get(company["id"])
            if old is None or (company["updatedAt"] or "") > (old["updatedAt"] or ""):
                latest[company["id"]] = company
        if len(latest) != 1:
            return {"status": "ambiguous" if latest else "missing"}
        company = next(iter(latest.values()))
        homepage = company.get("website")
        if not homepage:
            return {"status": "no_homepage"}
        homepage = homepage.replace("http://", "https://", 1)
        logos.origin(homepage)
        result = {"status":"verified", "id":company["id"], "name":company["name"], "homepage":homepage}
        if company.get("englishName"):
            result["aliases"] = [company["englishName"]]
        return result
    except (httpx.HTTPError, ValueError, TypeError, KeyError, AttributeError):
        return {"status": "retry"}


def discover(con, *, names=None, limit=20, budget=30, clock=time.time, provider=lookup):
    """실제 공고/기업 목록에 있는 이름만 조회한다. 실패·부재는 별도 간격으로 재시도한다."""
    from app.job_postings import clean_company
    candidates = {}
    selected = {key(name) for name in names} if names is not None else None
    if con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='postings'").fetchone():
        for name, in con.execute("SELECT org FROM postings ORDER BY last_seen DESC" if "last_seen" in {r[1] for r in con.execute("PRAGMA table_info(postings)")} else "SELECT org FROM postings"):
            if name:
                candidates.setdefault(key(name), clean_company(name))
    columns = {row[1] for row in con.execute("PRAGMA table_info(companies)")}
    if "source" in columns:
        for name, source in con.execute("SELECT name,source FROM companies"):
            if source == "public_posting" or (selected is not None and key(name) in selected):
                candidates.setdefault(key(name), clean_company(name))
    known = set(logos.homepage_candidates(con))
    declared = logos.posting_logos(con)
    registered = registry()
    directory = logos.cache_dir(con)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "homepage-lookup.json"
    try:
        cache = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(cache, dict):
            cache = {}
    except (OSError, ValueError):
        cache = {}
    manifest = logos.read_manifest(directory)
    backfill = set()
    if {"source","raw"}.issubset(columns):
        backfill = {key(name) for name,raw in con.execute("SELECT name,raw FROM companies WHERE source='fsc_logo_lookup'") if raw is None}
    started = clock()
    stats = {"attempted":0, "stored":0, "deferred":0}
    available = True
    for identity, name in candidates.items():
        if not identity or (selected is not None and identity not in selected) :
            continue
        record = registered.get(identity)
        if record:
            homepage = record.get('homepage')
            if homepage:
                logos.origin(homepage)
            elif not (record.get('logoUrl') and record.get('logoEvidencePage')):
                stats['deferred'] += 1
                continue
            previous = con.execute("SELECT homepage,raw FROM companies WHERE source='logo_registry' AND source_id=?", (record["id"]+":"+identity,)).fetchone()
            proof={key:record[key] for key in ("sourcePage","logoUrl","logoEvidencePage") if record.get(key)}
            if not previous or previous[0] != homepage or json.loads(previous[1] or '{}') != proof:
                db.upsert_company(con,"logo_registry",record["id"]+":"+identity,name,homepage=homepage,raw=proof)
                con.execute("UPDATE companies SET homepage=?,raw=? WHERE source='logo_registry' AND source_id=?",(homepage,json.dumps(proof,ensure_ascii=False),record["id"]+":"+identity))
                con.commit()
                stats["stored"] += 1
            continue
        if len(declared.get(identity,set())) == 1 and not manifest.get(identity, {}).get("failed"):
            continue
        old = cache.get(identity,{})
        refresh = old.get("status")=="verified" and (started-old.get("checked",0)>=30*86400 or identity in backfill)
        if identity in known and not refresh:
            continue
        if not available:
            stats["deferred"] += 1
            continue
        old = cache.get(identity, {})
        ttl = 3600 if old.get("status") == "retry" else (30*86400 if old.get("status")=="verified" else 86400)
        if not refresh and "checked" in old and started - old["checked"] < ttl:
            continue
        if stats["attempted"] >= limit or clock()-started >= budget:
            break
        stats["attempted"] += 1
        result = provider(name)
        if result.get("status") == "unconfigured":
            stats["deferred"] += 1
            available = False
            continue
        cache[identity] = {"checked":started, "status":result["status"]}
        if result.get("status") == "verified":
            logos.origin(result["homepage"])
            stored_id = str(result["id"])+":"+identity
            raw = json.dumps({"aliases":result.get("aliases",[])},ensure_ascii=False)
            db.upsert_company(con,"fsc_logo_lookup",stored_id,name,homepage=result["homepage"],raw={"aliases":result.get("aliases",[])})
            con.execute("UPDATE companies SET raw=? WHERE source='fsc_logo_lookup' AND source_id=?",(raw,stored_id))
            con.commit()
            stats["stored"] += 1
        else:
            stats["deferred"] += 1
    con.commit()
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(cache,ensure_ascii=False),encoding="utf-8")
    temp.replace(path)
    return stats


def identities(con):
    """별칭을 합칠 때는 검증된 같은 법인/검토 등록부 ID만 허용한다."""
    columns = {row[1] for row in con.execute("PRAGMA table_info(companies)")}
    if not {"source", "source_id"}.issubset(columns):
        return {}
    values, reviewed = {}, {}
    for name, source, sid in con.execute("SELECT name,source,source_id FROM companies WHERE source IN ('fsc_logo_lookup','logo_registry')"):
        target = reviewed if source == "logo_registry" else values
        target.setdefault(logos.name_key(name),set()).add(source+":"+sid.split(":",1)[0])
    values.update(reviewed)
    return {name:next(iter(ids)) for name,ids in values.items() if len(ids)==1}


def labels_for(con, name):
    labels = [name]
    record = registry().get(key(name))
    if record:
        labels.extend([record["name"],*record.get("aliases",[])])
    columns = {row[1] for row in con.execute("PRAGMA table_info(companies)")}
    if not {"source","raw"}.issubset(columns):
        return labels
    for stored, raw in con.execute("SELECT name,raw FROM companies WHERE source='fsc_logo_lookup'"):
        if key(stored)!=key(name):
            continue
        try:
            labels.extend(json.loads(raw or "{}").get("aliases",[]))
        except (ValueError, AttributeError):
            pass
    return labels


def posting_search_labels(con):
    """공고 검색에 쓸 이름을 검증된 법인 단위로 한 번에 색인한다."""
    company_ids = identities(con)
    by_id = {}
    for name, company_id in company_ids.items():
        by_id.setdefault(company_id, set()).add(name)
    columns = {row[1] for row in con.execute("PRAGMA table_info(companies)")}
    if {"source", "source_id", "raw"}.issubset(columns):
        for name, sid, raw in con.execute(
            "SELECT name,source_id,raw FROM companies WHERE source='fsc_logo_lookup'"
        ):
            company_id = "fsc_logo_lookup:" + sid.split(":", 1)[0]
            if company_ids.get(key(name)) != company_id:
                continue
            try:
                aliases = json.loads(raw or "{}").get("aliases", [])
            except (ValueError, AttributeError):
                continue
            if isinstance(aliases, list):
                by_id[company_id].update(alias for alias in aliases if isinstance(alias, str))
    labels = {name: sorted(by_id[company_id]) for name, company_id in company_ids.items()}
    for name, record in registry().items():
        labels[name] = sorted({record["name"], *record.get("aliases", [])})
    return labels
