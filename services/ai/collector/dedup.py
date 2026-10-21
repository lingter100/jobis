"""출처 간 같은 공고 묶기. python -m collector.dedup  (collector.run 끝에서 자동 실행)

규칙
1. 확실한 연결: 잡알리오(api/gap/web)는 같은 공고 번호. 공채속보 원본 주소 == 그리팅/recruiter 공고 주소.
2. 같은 회사(정규화한 회사명 일치) 안에서, 서로 다른 출처 계열끼리만, 제목 유사도 >= 0.88, 마감일이 둘 다 있으면 ±1일 이내.
   유사도 높은 쌍부터 합치고, 한 묶음에 같은 출처의 서로 다른 공고가 들어가게 되면 합치지 않는다(연쇄 오병합 방지).
결과는 posting_groups(posting_id, group_id)에 매번 새로 저장한다.
"""
import difflib
import re
import sqlite3
import time
from collections import defaultdict
from datetime import date

from .config import DB_PATH

ORG_NOISE = re.compile(r"\(주\)|㈜|주식회사|\(재\)|재단법인|사단법인|\(유\)|유한회사|\(사\)|\s|[^\w가-힣]")
TITLE_NOISE = re.compile(r"\[\s*채용\s*\]|채용\s*공고|채용|모집\s*공고|모집|공고|공개|[^\w가-힣]")


def norm_org(s):
    s = re.sub(r"\(.*?\)", "", s or "")
    return ORG_NOISE.sub("", s).lower()


def norm_title(s, org=""):
    s = (s or "").lower()
    s = re.sub(r"^\s*\[\s*채용\s*\]\s*[^-]{1,40}?\s+-\s+", "", s)  # 데모데이 "[채용] 회사 - " 머리말
    if org:
        # 고용24 등은 제목에 "[삼성전자]"처럼 법인 표기 없는 회사명을 붙이므로 둘 다 지운다
        plain = re.sub(r"\(.*?\)|㈜|주식회사", "", org).strip().lower()
        for name in {org.lower(), plain} - {""}:
            s = s.replace(name, "")
    return TITLE_NOISE.sub("", s)


def norm_date(s):
    if not s:
        return None
    d = re.sub(r"\D", "", str(s))
    if len(d) == 6:
        d = "20" + d
    if len(d) != 8:
        return None
    try:
        return date(int(d[:4]), int(d[4:6]), int(d[6:8]))
    except ValueError:
        return None


class UF:
    def __init__(self):
        self.p = {}

    def find(self, x):
        self.p.setdefault(x, x)
        while self.p[x] != x:
            self.p[x] = self.p[self.p[x]]
            x = self.p[x]
        return x

    def union(self, a, b):
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.p[max(ra, rb)] = min(ra, rb)


ALLOW_DUP = {"work24"}


def build(con, title_threshold=0.88, use_orgmap=True):
    t0 = time.time()
    rows = con.execute("SELECT id, source, source_id, title, org, url, due_date FROM postings").fetchall()
    uf = UF()
    for r in rows:
        uf.find(r[0])
    stats = defaultdict(int)
    # 1) 확실한 연결
    alio = {}
    for pid, src, sid, title, org, url, due in rows:
        if src in ("alio_api", "alio_gap", "alio_web"):
            if sid in alio:
                uf.union(pid, alio[sid]); stats["alio_same_id"] += 1
            else:
                alio[sid] = pid
    # 주소 연결은 "개별 공고 주소"일 때만: 출처 안에서 딱 한 번 나오는 주소만 쓴다 (공통 목록 주소로 인한 오병합 방지)
    def key(u):
        return re.sub(r"/ko/o/", "/o/", u.rstrip("/").split("?")[0]) if u else None
    from collections import Counter
    cnt = Counter((src if not src.startswith("group:") else "group", key(url)) for _, src, _, _, _, url, _ in rows if url)
    url_index = {}
    for pid, src, sid, title, org, url, due in rows:
        fam_ = "group" if src.startswith("group:") else src
        if url and fam_ in ("greeting", "recruiter", "group") and cnt[(fam_, key(url))] == 1:
            url_index[key(url)] = pid
    for pid, src, sid, title, org, url, due in rows:
        if src == "work24_gongchae" and url and cnt[("work24_gongchae", key(url))] == 1 and key(url) in url_index:
            uf.union(pid, url_index[key(url)]); stats["gongchae_url"] += 1
        elif src == "work24_gongchae" and url and cnt[("work24_gongchae", key(url))] > 1:
            stats["gongchae_url_shared_skipped"] += 1
    # 2) 같은 회사 안 제목 유사도 — 다른 출처 계열끼리만, 유사도 높은 쌍부터, 오병합 제약 하에 합친다
    fam = lambda src: "alio" if src.startswith("alio") else src
    members = {}  # root -> {family: set(source_id)}
    info = {r[0]: (fam(r[1]), r[2]) for r in rows}
    def fams_of(root):
        if root not in members:
            members[root] = defaultdict(set)
        return members[root]
    for pid, (f, sid) in info.items():
        fams_of(uf.find(pid))[f].add(sid)
    def can_merge(ra, rb):
        A, B = fams_of(ra), fams_of(rb)
        for f in set(A) & set(B):
            if f not in ALLOW_DUP and len(A[f] | B[f]) > 1:
                return False
        return True
    def merge(a, b):
        ra, rb = uf.find(a), uf.find(b)
        if ra == rb or not can_merge(ra, rb):
            return False
        A, B = fams_of(ra), fams_of(rb)
        uf.union(a, b)
        r = uf.find(a)
        merged = defaultdict(set)
        for d in (A, B):
            for f, ids in d.items():
                merged[f] |= ids
        members[r] = merged
        return True
    # 1단계 연결 이후 상태 반영: 1단계에서 합쳐진 묶음의 계열 정보 재계산
    members.clear()
    for pid, (f, sid) in info.items():
        fams_of(uf.find(pid))[f].add(sid)

    # 회사명 키 후보(orgmap): 약자 한글 표기·영문명·플랫폼 호스트명 별칭까지 같은 회사로 본다
    from . import orgmap
    alias = orgmap.build_aliases(con) if use_orgmap else {}
    buckets = defaultdict(list)
    info2 = {}
    for pid, src, sid, title, org, url, due in rows:
        ks = orgmap.keys(org, alias) if use_orgmap else ({norm_org(org)} if norm_org(org) else set())
        info2[pid] = (fam(src), norm_title(title, org), norm_date(due))
        for k in ks:
            buckets[k].append(pid)
    cand = set()
    for k, lst in buckets.items():
        if len(lst) < 2 or len(lst) > 3000:
            continue
        for i in range(len(lst)):
            for j in range(i + 1, len(lst)):
                a, b = lst[i], lst[j]
                cand.add((a, b) if a < b else (b, a))
    pairs = []
    compared = 0
    for a, b in cand:
        fa, ta, da = info2[a]
        fb, tb, db_ = info2[b]
        if fa == fb or not ta or not tb:
            continue
        if da and db_ and abs((da - db_).days) > 1:
            continue
        compared += 1
        sim = 1.0 if ta == tb else difflib.SequenceMatcher(None, ta, tb).ratio()
        if sim >= title_threshold:
            pairs.append((sim, a, b))
    pairs.sort(reverse=True)
    for sim, a, b in pairs:
        if merge(a, b):
            stats["org_title"] += 1
        else:
            stats["blocked_by_constraint"] += 1
    con.execute("DROP TABLE IF EXISTS posting_groups")
    con.execute("CREATE TABLE posting_groups (posting_id INTEGER PRIMARY KEY, group_id INTEGER)")
    con.executemany("INSERT INTO posting_groups VALUES(?,?)", [(r[0], uf.find(r[0])) for r in rows])
    con.execute("CREATE INDEX IF NOT EXISTS ix_pg_group ON posting_groups(group_id)")
    con.commit()
    groups = len({uf.find(r[0]) for r in rows})
    return {"postings": len(rows), "groups": groups, "compared_pairs": compared, "links": dict(stats),
            "seconds": round(time.time() - t0, 1)}


if __name__ == "__main__":
    con = sqlite3.connect(DB_PATH, timeout=120)
    print(build(con))
