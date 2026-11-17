"""맞춤 공고 추천 (S15P31B103-213, ADR-0063).

사용자가 보낸 희망 조건·기술·경험으로 진행 중 공고를 고른다. 사용자 자료는 요청 안에서만 쓰고 저장·기록하지 않는다.
1. 필수 조건 거르기: 같은 조건 안은 OR, 조건끼리는 AND. 공고 정보로 **확인된** 위반만 뺀다.
   정보가 없거나(분석 전·근무지 미기재) 해석하지 못하면 빼지 않고 "확인 필요"로 남긴다 (ADR-0042와 같은 원칙).
2. 관련도 순위: 기술·경험 글과 직무 글(직무명·분류·자격요건·우대사항)의 키워드 점수(BM25), 문장 임베딩 유사도,
   기술이 자격요건·우대사항에 그대로 나온 개수를 가중 RRF로 합친다. 기술·경험이 없으면 새로 올라온 순서.
3. 추천 이유: 맞은 조건, 요건 문장에 나온 기술(근거 문장 포함), 확인할 조건. 합격 가능성 같은 숫자는 만들지 않는다.

공고 분석 값(근무지·자격요건 등)은 검수 전 모델 결과다(ANALYSIS_NOTICE). 로컬 수집 DB의 posting_analysis가 있으면
그것을, 없으면 중앙 MySQL(ADR-0055와 같은 접속 설정)에서 필요한 칸만 한 번에 읽어 목록 캐시와 같은 수명으로 둔다.
"""
import json
import math
import os
import re
import threading
import time
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from app import semantic
from app.job_postings import category_from_sentences

RRF_K = 60
WEIGHTS = {"bm25": 1.0, "vector": 0.5, "skills": 1.0, "preferences": 0.7, "keywords": 2.0}
# 문장 핵심어(EXP-0168)가 이 수 이상의 공고에 있으면 그 공고만 추천한다. 적으면 핵심어 공고를 맨 앞에 두고
# 나머지(조건만 맞는 공고)는 keywordMatched=false로 표시해 화면이 구분해 보여 준다.
KEYWORD_MIN_POSTINGS = 5
MAX_TEXT = 4000           # 경험 글은 앞부분만 쓴다 (요청 하나의 계산 시간 상한)
MAX_REQ_CHARS = 1500      # 직무 하나의 요건 글 상한
REGIONS = {
    "서울": ["서울", "강남", "서초", "송파", "마포", "영등포", "구로", "금천", "성수", "여의도", "종로", "용산", "강서", "성동", "광진"],
    "경기": ["경기", "성남", "판교", "분당", "수원", "용인", "화성", "동탄", "평택", "안양", "고양", "일산", "부천", "안산", "이천",
           "김포", "파주", "광명", "하남", "의왕", "군포", "시흥", "오산", "구리", "남양주", "기흥", "과천", "광교", "여주", "안성"],
    "인천": ["인천", "송도", "부평", "청라"],
    "부산": ["부산"], "대구": ["대구"], "광주": ["광주광역시", "광주 광산", "광주 북구", "광주 서구", "광주 남구", "광주 동구"],
    "대전": ["대전", "유성"], "울산": ["울산"], "세종": ["세종"],
    "강원": ["강원", "춘천", "원주", "강릉"], "충북": ["충북", "충청북도", "청주", "충주", "오송", "오창", "진천", "음성"],
    "충남": ["충남", "충청남도", "천안", "아산", "당진", "서산"], "전북": ["전북", "전라북도", "전주", "군산", "익산", "완주"],
    "전남": ["전남", "전라남도", "여수", "순천", "목포", "광양", "나주"], "경북": ["경북", "경상북도", "구미", "포항", "경주", "안동", "김천"],
    "경남": ["경남", "경상남도", "창원", "김해", "거제", "진주", "양산", "통영"], "제주": ["제주"],
    "재택": ["재택", "원격", "리모트", "remote"],
    "해외": ["해외", "미국", "일본", "중국", "베트남", "싱가포르", "독일", "영국", "인도네시아", "overseas"],
}
REGION_NAMES = list(REGIONS)
_SKILL_SPLIT = re.compile(r"[\s,/·()\[\]]+")


def regions_of(text):
    """근무지 원문 → 시·도 이름 집합. 해석하지 못하면 빈 집합 (위반으로 보지 않는다)."""
    low = (text or "").lower()
    found = {name for name, keys in REGIONS.items() if any(k.lower() in low for k in keys)}
    if "광주" in low and "경기" not in found and not any(k in low for k in ("경기 광주", "경기도 광주", "광주시")):
        found.add("광주")
    elif any(k in low for k in ("경기 광주", "경기도 광주", "광주시")):
        found.add("경기")
    return found


def _known(fact):
    return fact.get("value") if isinstance(fact, dict) and fact.get("state") == "known" and fact.get("value") else None


def compact(label):
    """분석 결과에서 추천에 쓰는 칸만 남긴다: 직무별 근무지·경력·고용형태와 요건 문장."""
    jobs = [j for j in (label or {}).get("jobs") or [] if isinstance(j, dict)]
    locations = [v for v in (_known(j.get("location")) for j in jobs) if v]
    careers = sorted({v for v in (_known(j.get("career_level")) for j in jobs) if v})
    reqs, prefs = [], []
    for j in jobs:
        reqs += [v for v in (_known(f) for f in j.get("requirements") or []) if v]
        prefs += [v for v in (_known(f) for f in j.get("preferred") or []) if v]
    return {"location": " / ".join(dict.fromkeys(locations)), "regions": sorted(set().union(*map(regions_of, locations)))
            if locations else [], "careers": careers, "requirements": list(dict.fromkeys(reqs))[:40],
            "preferred": list(dict.fromkeys(prefs))[:40]}


# ---------- 분석 값 읽기 ----------

def _local_facts(con, row_ids):
    from collector import analysis
    found = analysis.read(con, row_ids)
    return {rid: compact(v["label"]) for rid, v in found.items() if v.get("status") == "ok" and v.get("inputMatchesPosting")}


def _central_facts(con, row_ids, batch=200):
    """중앙 MySQL에서 요청한 공고들의 분석 값 중 필요한 칸만 읽는다. 출처·공고 키와 원문 주소가 같은 결과만 쓴다.

    한 쿼리를 짧게(키 200개, 인덱스를 쓰는 (source, source_id) IN) 나눠 읽는다. 처음 만든 BINARY 비교 OR 1,500개
    쿼리는 개발 서버에서 실패했다(2026-10-27). 대소문자 정확 대조는 받아 온 뒤 사전 키로 한다.
    묶음 하나가 실패하면 한 번 다시 시도하고, 그래도 실패한 묶음은 건너뛴다(그 공고는 확인 필요로 남는다).
    """
    import time as _time

    from app.ai import central_analysis
    local = {}
    ids = list(row_ids)
    for i in range(0, len(ids), 900):
        part = ids[i:i + 900]
        for rid, source, source_id, url in con.execute(
                f"SELECT id, source, source_id, url FROM postings WHERE id IN ({','.join('?' * len(part))})", part):
            local[(source, source_id)] = (rid, url)
    keys = list(local)
    out = {}
    paths = ("$.jobs[*].location", "$.jobs[*].career_level", "$.jobs[*].requirements", "$.jobs[*].preferred")
    failed = []
    for i in range(0, len(keys), batch):
        part = keys[i:i + batch]
        sql = ("SELECT p.source, p.source_id, p.url, a.input_url, "
               + ", ".join(f"JSON_EXTRACT(a.label, '{p}') AS c{n}" for n, p in enumerate(paths))
               + " FROM collector_postings p JOIN collector_posting_analysis a ON a.posting_id = p.id "
               f"WHERE a.status = 'ok' AND (p.source, p.source_id) IN ({','.join(['(%s,%s)'] * len(part))})")
        rows = None
        for attempt in range(2):
            try:
                with central_analysis._snapshot() as cur:  # 접속 설정·읽기 전용 스냅샷은 ADR-0055 모듈을 그대로 쓴다
                    cur.execute(sql, tuple(x for key in part for x in key))
                    rows = cur.fetchall()
                break
            except central_analysis.AnalysisUnavailable as exc:
                if exc.code == "ANALYSIS_SOURCE_NOT_CONFIGURED":
                    raise
                if attempt:
                    failed.append(exc.code)
                _time.sleep(0.5)
        for row in rows or []:
            rid, url = local.get((row["source"], row["source_id"]), (None, None))
            if rid is None or not url or url != row["url"] or url != row["input_url"]:
                continue
            cols = [json.loads(row[f"c{n}"]) if row[f"c{n}"] else [] for n in range(len(paths))]
            jobs = [{"location": loc, "career_level": car, "requirements": req or [], "preferred": pref or []}
                    for loc, car, req, pref in zip(*[c + [None] * (max(map(len, cols)) - len(c)) for c in cols])]
            out[rid] = compact({"jobs": jobs})
    if failed and not out:
        raise central_analysis.AnalysisUnavailable(failed[0])
    return out, len(failed)


# 중앙 분석 값은 직무별로 재사용한다(EXP-0167). 목록 캐시가 바뀔 때마다 진행 중 직무 약 1만1천 개를 중앙 MySQL에서
# 다시 읽으면 40초 넘게 걸렸다. 키는 (행 ID, 지금 원문 주소)라 주소가 바뀐 공고는 다시 읽는다. 없음(분석 없음)도 기억한다.
# 새 분석은 주로 GPU 작업자의 로컬 분석(매번 읽음)으로 들어오므로, 중앙 값은 6시간까지 늦게 반영돼도 된다.
# 배포로 AI가 재시작돼도 다시 읽지 않도록 수집 DB 옆(같은 데이터 볼륨)에 파일로 남긴다.
CENTRAL_FACTS_TTL = 6 * 3600
PERSIST = True
CACHE_FILE_NAME = "recommend_central_facts.json"
_central_cache: dict = {}
_central_cache_lock = threading.Lock()
_disk = {"loaded": None}


def _cache_file(con):
    try:
        path = con.execute("PRAGMA database_list").fetchone()[2]
    except Exception:  # noqa: BLE001 -- 경로를 모르면 파일 캐시 없이 동작한다
        return None
    return Path(path).parent / CACHE_FILE_NAME if path else None


def _load_disk(path):
    """처음 한 번 파일 캐시를 메모리로 올린다(_central_cache_lock 안에서 부른다)."""
    if not PERSIST or path is None or _disk["loaded"] == path:
        return
    _disk["loaded"] = path
    try:
        items = json.loads(path.read_text(encoding="utf-8"))["items"]
        for rid, url, at, value in items:
            _central_cache.setdefault((rid, url), (at, value))
    except (OSError, ValueError, KeyError, TypeError):
        pass


def _save_disk(path, now):
    if not PERSIST or path is None:
        return
    with _central_cache_lock:
        items = [[rid, url, at, value] for (rid, url), (at, value) in _central_cache.items()
                 if now - at < CENTRAL_FACTS_TTL]
    tmp = path.with_suffix(".tmp")
    try:
        tmp.write_text(json.dumps({"items": items}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, path)
    except OSError as exc:
        print(f"[recommend] 분석 값 캐시 저장 실패: {type(exc).__name__}", flush=True)


def _urls(con, row_ids):
    out = {}
    ids = list(row_ids)
    for i in range(0, len(ids), 900):
        part = ids[i:i + 900]
        out.update(con.execute(f"SELECT id, url FROM postings WHERE id IN ({','.join('?' * len(part))})", part))
    return out


def _cached_central_facts(con, row_ids, now=None):
    """(facts, 실패 묶음 수, 중앙에서 새로 읽은 직무 수). 캐시가 신선한 직무는 중앙을 다시 읽지 않는다."""
    now = time.time() if now is None else now
    urls = _urls(con, row_ids)
    keys = {rid: (rid, urls.get(rid)) for rid in row_ids}
    path = _cache_file(con)
    with _central_cache_lock:
        _load_disk(path)
        fresh = {rid: _central_cache[k] for rid, k in keys.items()
                 if k in _central_cache and now - _central_cache[k][0] < CENTRAL_FACTS_TTL}
    missing = [rid for rid in row_ids if rid not in fresh]
    facts, failed = _central_facts(con, missing) if missing else ({}, 0)
    with _central_cache_lock:
        for rid in missing:
            # 일부 묶음이 실패했으면 어느 직무가 빠졌는지 모르므로 '분석 없음'은 기억하지 않는다
            if rid in facts or not failed:
                _central_cache[keys[rid]] = (now, facts.get(rid))
    if missing:
        _save_disk(path, now)
    out = {rid: value for rid, (_, value) in fresh.items() if value is not None}
    out.update(facts)
    return out, failed, len(missing)


def reset_caches():
    """시험·운영 점검용: 중앙 분석 값 캐시와 현재 색인을 비운다."""
    with _central_cache_lock:
        _central_cache.clear()
        _disk["loaded"] = None
    with _lock:
        _state.update(engine=None, building=False)
        recent.clear()


def load_facts(con, row_ids):
    """{행 ID: compact}. 로컬 분석(GPU 작업자 결과, ADR-0148)을 먼저 쓰고 나머지는 중앙에서 읽는다.

    예전에는 로컬 표에 한 건이라도 있으면 로컬만 읽었다. 개발 DB에 매일 분석이 조금씩 쌓이면 중앙의 기존 분석을
    전부 잃게 되므로 공고별로 합친다. 중앙을 못 읽어도 로컬 결과와 조건·순위는 동작해야 한다.
    """
    has_local = con.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='posting_analysis'").fetchone()
    local = _local_facts(con, row_ids) if has_local else {}
    rest = [rid for rid in row_ids if rid not in local]
    tag = "local+" if local else ""
    if not rest:
        return local, "local"
    try:
        facts, failed, fetched = _cached_central_facts(con, rest)
        return {**facts, **local}, tag + "central_mysql" + (f":partial({failed})" if failed else "") + (
            f":cached({len(rest) - fetched})" if fetched < len(rest) else "")
    except Exception as exc:  # noqa: BLE001 -- 분석 값 없이도 조건·순위는 동작해야 한다 (접속 상세는 남기지 않는다)
        code = getattr(exc, "code", None) or type(exc).__name__
        print(f"[recommend] 분석 값 읽기 실패: {code}", flush=True)
        return local, tag + f"unavailable:{code}"


# ---------- 색인 ----------

def _deadline(position):
    """직무의 접수 마감 시각(epoch 초). 상시·수시 직무와 읽지 못한 값은 None(시각으로 빼지 않는다).
    endAt은 출처가 시각을 주면 그 시각, 날짜만 주면 그날 23:59:59이고 한국 시각(+09:00)이 붙어 있다(job_postings._iso)."""
    if position.get("isRolling") or not position.get("endAt"):
        return None
    try:
        end = datetime.fromisoformat(position["endAt"])
    except (ValueError, TypeError):
        return None
    return end.timestamp() if end.tzinfo else None


class Recommender:
    """진행 중 공고 목록 하나에 대한 추천 색인. 목록 캐시와 같은 수명으로 둔다."""

    def __init__(self, con, items, search_index, facts=None):
        t0 = time.time()
        self.items = items
        self.search = search_index                     # semantic.Index (벡터 행렬을 다시 읽지 않고 함께 쓴다)
        self.pairs = [(posting, position) for posting in items for position in posting["positions"]]
        self._keyword_text = None
        self._fact_by_row = None
        # 추천 대상 선별용(S15P31B103-434). 목록은 마감 확인을 표시만 하지만, 추천은 지원할 수 없는 직무를 고르지 않는다
        self.closed = [bool(pos.get("applicationClosed")) for _, pos in self.pairs]
        self.deadlines = [_deadline(pos) for _, pos in self.pairs]
        if facts is None:
            facts, self.facts_source = load_facts(con, [pos["rowId"] for _, pos in self.pairs])
        else:
            self.facts_source = "given"
        self.facts = [facts.get(pos["rowId"]) for _, pos in self.pairs]
        # 직무명·원문에 분야 단서가 없어 기본값으로 둔 직무는 분석한 자격요건·우대사항 문장으로 다시 정한다 (EXP-0042)
        self.categories = []
        for (_, pos), fact in zip(self.pairs, self.facts):
            guess = None
            if pos.get("categoryGuessed") and fact:
                guess = category_from_sentences(fact.get("requirements", []) + fact.get("preferred", []))
            self.categories.append(guess or pos["category"])
        self.recategorized = sum(c != pos["category"] for c, (_, pos) in zip(self.categories, self.pairs))
        texts = []
        for (posting, position), fact in zip(self.pairs, self.facts):
            req = " ".join((fact or {}).get("requirements", []) + (fact or {}).get("preferred", []))[:MAX_REQ_CHARS]
            texts.append(f"{semantic.keyword_text(posting, position)} {req}")
        self.req_text = [" ".join((f or {}).get("requirements", []) + (f or {}).get("preferred", [])).lower()
                         for f in self.facts]
        self.docs = [Counter(semantic.tokenize(t)) for t in texts]
        self.lengths = np.array([sum(d.values()) for d in self.docs], dtype=np.float32)
        self.avg_len = float(self.lengths.mean()) if len(self.docs) else 1.0
        df = Counter(tok for d in self.docs for tok in d)
        n = len(self.docs)
        self.idf = {tok: math.log(1 + (n - c + 0.5) / (c + 0.5)) for tok, c in df.items()}
        self.postings_of = defaultdict(list)
        for i, d in enumerate(self.docs):
            for tok in d:
                self.postings_of[tok].append(i)
        # 검색 색인의 직무 순서와 같은지 확인하고 벡터 행을 맞춘다
        same = search_index is not None and len(search_index.owner) == len(self.pairs)
        self.vec_rows = search_index.vec_rows if same else []
        self.matrix = search_index.matrix if same else np.zeros((0, semantic.DIM), dtype=np.float32)
        self.build_seconds = round(time.time() - t0, 2)

    def bm25(self, query_tokens, k1=1.5, b=0.75, allowed=None):
        scores = defaultdict(float)
        for tok, qtf in Counter(query_tokens).items():
            idf = self.idf.get(tok)
            if idf is None:
                continue
            for i in self.postings_of[tok]:
                if allowed is not None and i not in allowed:
                    continue
                tf = self.docs[i][tok]
                scores[i] += min(qtf, 3) * idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * self.lengths[i] / self.avg_len))
        return sorted(scores, key=scores.get, reverse=True)

    def vector(self, text, allowed):
        # 서버 시작 직후 임베딩 모델을 불러오는 동안에는 기다리지 않고 의미 유사도 순위만 뺀다(키워드·기술·핵심어 순위는 그대로)
        if not len(self.vec_rows) or not text or not semantic.available():
            return []
        sims = self.matrix @ semantic.embed([text])[0]
        order = [self.vec_rows[j] for j in np.argsort(-sims)]
        return [i for i in order if i in allowed][:500]

    def check(self, i, cond):
        """직무 하나의 조건 검사 → (통과 여부, {조건: matched|unknown}). 확인된 위반만 탈락."""
        posting, position = self.pairs[i]
        fact = self.facts[i] or {}
        checks = {}
        if cond["categories"]:
            if self.categories[i] not in cond["categories"]:
                return False, "category"
            checks["category"] = "matched"
        if cond["employmentTypes"]:
            types = set(position.get("employmentTypes") or [])
            if not types:
                checks["employmentType"] = "unknown"
            elif types & cond["employmentTypes"]:
                checks["employmentType"] = "matched"
            else:
                return False, "employmentType"
            # 목록 표기가 신입이어도 분석한 경력 수준이 모두 '경력'(또는 반대)으로 확인되면 뺀다 (EXP-0035)
            wanted = cond["employmentTypes"] & {"신입", "경력"}
            careers = set(fact.get("careers") or [])
            if len(wanted) == 1 and careers and careers <= ({"신입", "경력"} - wanted):
                return False, "careerLevel"
        if cond["companyTypes"]:
            if posting.get("companyType") not in cond["companyTypes"]:
                return False, "companyType"
            checks["companyType"] = "matched"
        if cond["regions"]:
            regions = set(fact.get("regions") or [])
            if "전국" in (fact.get("location") or ""):
                checks["region"] = "matched"   # 전국 근무는 어느 지역을 골라도 맞는다
            elif not regions:
                checks["region"] = "unknown"
            elif regions & cond["regions"]:
                checks["region"] = "matched"
            else:
                return False, "region"
        return True, checks

    def preference_hits(self, i, prefs):
        """선호 조건(빼지 않고 위로 올림) 중 확인된 값이 겹치는 항목 (EXP-0046).
        EXP-0046에서 기준(nDCG +0.03)을 넘지 못해 API에는 열지 않았다. 평가 스크립트와 후속 실험용이다."""
        posting, position = self.pairs[i]
        fact = self.facts[i] or {}
        hits = []
        if prefs["categories"] and self.categories[i] in prefs["categories"]:
            hits.append("category")
        if prefs["employmentTypes"] and set(position.get("employmentTypes") or []) & prefs["employmentTypes"]:
            hits.append("employmentType")
        if prefs["companyTypes"] and posting.get("companyType") in prefs["companyTypes"]:
            hits.append("companyType")
        if prefs["regions"] and (set(fact.get("regions") or []) & prefs["regions"] or "전국" in (fact.get("location") or "")):
            hits.append("region")
        return hits

    def unavailable(self, i, now):
        """지원할 수 없는 직무면 그 이유, 아니면 None. 지원 링크 확인으로 마감이 확인됐거나 마감 시각이 지난 직무다.
        색인은 날짜 단위(오늘 이후 마감)로 만든 목록이라, 오늘 17:00처럼 이미 지난 마감은 요청 시각으로 다시 거른다.
        공고의 모든 직무가 여기 걸리면 그 공고는 추천에 나오지 않고, 일부만 걸리면 남은 직무만 추천 직무가 된다."""
        if self.closed[i]:
            return "applicationClosed"
        if self.deadlines[i] is not None and self.deadlines[i] < now:
            return "deadlinePassed"
        return None

    def recommend(self, conditions, profile, limit=20, preferences=None, now=None):
        """now는 마감 시각을 견줄 기준 시각(시간대가 있는 datetime). 없으면 지금이다."""
        t0 = time.time()
        now = (now or datetime.now(UTC)).timestamp()
        keys = ("categories", "employmentTypes", "companyTypes", "regions")
        cond = {k: set(conditions.get(k) or []) for k in keys}
        prefs = {k: set((preferences or {}).get(k) or []) for k in keys}
        passed, checks, excluded = set(), {}, Counter()
        for i in range(len(self.pairs)):
            reason = self.unavailable(i, now)
            if reason:
                excluded[reason] += 1
                continue
            ok, detail = self.check(i, cond)
            if ok:
                passed.add(i)
                checks[i] = detail
            else:
                excluded[detail] += 1
        skills = list(dict.fromkeys(s.strip() for s in profile.get("skills") or [] if s and s.strip()))[:50]
        keywords = list(dict.fromkeys(k.strip() for k in profile.get("keywords") or [] if k and k.strip()))[:20]
        experience = " ".join(profile.get("experiences") or [])[:MAX_TEXT]
        query_tokens = semantic.tokenize(" ".join(skills * 2 + keywords * 2) + " " + experience)
        personalized = bool(query_tokens)
        # 핵심어(예: 병원)가 공고명·회사명·직무명·분석 요건에 있는 직무. 충분하면 그 직무만 순위에 올린다
        kw_hits = {}
        for i in passed:
            found = [k for k in keywords if len(k) >= 2 and k.replace(" ", "").lower() in self.keyword_text(i)]
            if found:
                kw_hits[i] = found
        restricted = len({self.pairs[i][0]["id"] for i in kw_hits}) >= KEYWORD_MIN_POSTINGS
        if restricted:
            passed = set(kw_hits)
        hits = {}
        for i in passed:
            text = self.req_text[i]
            found = [s for s in skills if len(s) >= 2 and s.lower() in text]
            if found:
                hits[i] = found
        pref_hits = {i: h for i in passed if (h := self.preference_hits(i, prefs))} if any(prefs.values()) else {}
        # 기술·경험이 없거나 관련도 점수가 없는 공고: 조건이 모두 확인된 공고, 선호가 더 맞는 공고, 새로 올라온 순서
        fallback = sorted(sorted(passed, key=lambda i: self.pairs[i][0].get("lastAddedAt") or "", reverse=True),
                          key=lambda i: (sum(v == "unknown" for v in checks[i].values()), -len(pref_hits.get(i, []))))
        if personalized:
            rankings = [(self.bm25(query_tokens, allowed=passed), WEIGHTS["bm25"]),
                        (self.vector(" ".join(skills + keywords)[:500] or experience[:500], passed), WEIGHTS["vector"]),
                        (sorted(hits, key=lambda i: -len(hits[i])), WEIGHTS["skills"]),
                        (sorted(pref_hits, key=lambda i: -len(pref_hits[i])), WEIGHTS["preferences"]),
                        (sorted(kw_hits, key=lambda i: -len(kw_hits[i])), WEIGHTS["keywords"])]
            fused = defaultdict(float)
            for ranking, weight in rankings:
                for rank, i in enumerate(ranking):
                    fused[i] += weight / (RRF_K + rank + 1)
            # 핵심어가 맞는 직무는 융합 점수와 관계없이 항상 앞에 둔다
            order = sorted(fused, key=lambda i: (i in kw_hits, fused[i]), reverse=True)
            order += [i for i in fallback if i not in fused]
        else:
            order = fallback
        out, by_posting = [], {}
        for i in order:
            posting = self.pairs[i][0]
            if posting["id"] not in by_posting:
                if len(out) >= limit:
                    continue
                by_posting[posting["id"]] = {"posting": posting, "positions": []}
                out.append(by_posting[posting["id"]])
            entry = by_posting[posting["id"]]
            if len(entry["positions"]) < 3:
                entry["positions"].append(self._explain(i, checks[i], hits.get(i, []), pref_hits.get(i, [])))
                entry.setdefault("keywords", []).extend(kw_hits.get(i, []))
        items = [{**e["posting"], "recommendation": {**self._summary(e["positions"]),
                                                     "matchedKeywords": list(dict.fromkeys(e.get("keywords", []))),
                                                     "keywordMatched": bool(e.get("keywords"))}} for e in out]
        unknown = sum(1 for i in passed if "unknown" in checks[i].values())
        return {"items": items, "total": len(items), "personalized": personalized,
                "counts": {"positions": len(self.pairs), "recategorized": self.recategorized, "passed": len(passed),
                           "needsConfirmation": unknown,
                           "excluded": dict(excluded), "returned": len(items),
                           "keywordMatched": len({self.pairs[i][0]["id"] for i in kw_hits}), "keywordRestricted": restricted,
                           "keywords": keywords},
                "analysisSource": self.facts_source, "seconds": round(time.time() - t0, 3)}

    def fact_of(self, row_id):
        """직무 행 ID → 분석 값(없으면 None). AI 정밀 추천의 공고 요약에 쓴다 (S15P31B103-348)."""
        if self._fact_by_row is None:
            self._fact_by_row = {pos["rowId"]: fact for (_, pos), fact in zip(self.pairs, self.facts)}
        return self._fact_by_row.get(row_id)

    def keyword_text(self, i):
        """핵심어 대조용 글: 공고명·회사명·직무명·분석 요건(공백 없이 소문자). 처음 쓸 때 만든다."""
        if self._keyword_text is None:
            self._keyword_text = [
                "".join([posting.get("title") or "", posting.get("companyName") or "", position.get("name") or "", req]).replace(" ", "").lower()
                for (posting, position), req in zip(self.pairs, self.req_text)]
        return self._keyword_text[i]

    def _explain(self, i, checks, skills, preferences=()):
        _, position = self.pairs[i]
        fact = self.facts[i] or {}
        evidence = []
        for s in skills[:5]:
            sentence = next((x for x in fact.get("requirements", []) + fact.get("preferred", []) if s.lower() in x.lower()), None)
            evidence.append({"skill": s, "evidence": (sentence or "")[:160],
                             "kind": "requirement" if sentence in fact.get("requirements", []) else "preferred"})
        return {"id": position["id"], "rowId": position["rowId"], "name": position["name"], "category": self.categories[i],
                "location": fact.get("location") or None, "regions": fact.get("regions") or [],
                "careerLevels": fact.get("careers") or [], "checks": checks, "matchedSkills": evidence,
                "matchedPreferences": list(preferences), "analyzed": bool(self.facts[i])}

    @staticmethod
    def _summary(positions):
        labels = {"category": "희망 직무", "employmentType": "고용 형태", "companyType": "기업 형태", "region": "근무 지역"}
        reasons, confirm = [], []
        top = positions[0]
        for key, state in top["checks"].items():
            (reasons if state == "matched" else confirm).append(labels[key])
        skills = [m["skill"] for m in top["matchedSkills"]]
        return {"positions": positions, "matchedConditions": reasons, "needsConfirmation": confirm,
                "matchedPreferences": [labels[k] for k in top["matchedPreferences"]], "matchedSkills": skills}


_lock = threading.Lock()        # 색인 조회·교체
_build_lock = threading.Lock()  # 색인 생성은 한 번에 하나
_state = {"engine": None, "building": False}
recent = {}                     # 방금 확인한 색인 {engine, day, until}. 요청마다 DB 상태를 다시 세지 않게 한다(EXP-0178)


def get(entry, con, search_index, connect=None):
    """목록 캐시 항목에 맞는 추천 색인. 목록이 새로 계산되면 색인도 새로 만든다.

    목록 캐시는 수집·로고·지원 링크 갱신으로 자주 바뀐다. 그때마다 요청이 색인 생성을 기다리면 수십 초가 걸렸다(EXP-0167).
    connect가 있으면 새 색인은 백그라운드 스레드 하나가 만들고, 그동안은 직전 색인으로 바로 답한다(몇 분 늦은 목록).
    색인이 아직 하나도 없을 때(서버 시작 직후)만 요청이 기다린다.
    search_index는 색인 객체 또는 연결을 받아 색인을 돌려주는 함수다. 함수면 새 색인을 만들 때만 부른다.
    """
    with _lock:
        engine = entry.get("recommend")
        if engine is not None:
            return engine
        previous = _state["engine"]
        if previous is not None and connect is not None:
            if not _state["building"]:
                _state["building"] = True
                threading.Thread(target=_rebuild, args=(entry, search_index, connect), daemon=True).start()
            return previous
    with _build_lock:
        with _lock:
            if entry.get("recommend") is not None:
                return entry["recommend"]
        engine = Recommender(con, entry["items"], _index(search_index, con))
        with _lock:
            entry["recommend"] = engine
            _state["engine"] = engine
        return engine


def _index(search_index, con):
    return search_index(con) if callable(search_index) else search_index


def _rebuild(entry, search_index, connect):
    started = time.time()
    try:
        with _build_lock:
            con = connect()
            try:
                engine = Recommender(con, entry["items"], _index(search_index, con))
            finally:
                con.close()
        with _lock:
            entry["recommend"] = engine
            _state["engine"] = engine
        print(f"[recommend] 색인 교체 {time.time() - started:.1f}초 ({engine.facts_source})", flush=True)
    except Exception as exc:  # noqa: BLE001 -- 실패해도 직전 색인으로 계속 답한다
        print(f"[recommend] 색인 다시 만들기 실패: {type(exc).__name__}", flush=True)
    finally:
        with _lock:
            _state["building"] = False
