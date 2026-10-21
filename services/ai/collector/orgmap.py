"""회사명 기준 키 만들기 (출처마다 다르게 적힌 같은 회사를 하나로).

1. 기본 정규화: 법인 표기·괄호·공백·기호 제거, 끝의 '채용'·'그룹'·'recruit' 제거, 소문자.
2. 한글로 읽은 영문 약자를 알파벳으로: '에스케이'→'sk', '엘에스이'→'lse', '에이치에스효성'→'hs효성'.
   (앞쪽에 연속된 알파벳 이름 음절만 바꾼다. 일반 단어가 바뀌지 않도록 최소 2글자 약자만.)
3. 별칭 표: 채용 플랫폼 영문 호스트명 → 그 주소를 원본으로 쓴 공고의 회사명 (공채속보·잡알리오),
   OpenDART 영문명 → 한글명.
"""
import re
import sqlite3
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict

from .config import ROOT

LEGAL = re.compile(r"\(주\)|㈜|주식회사|\(재\)|재단법인|사단법인|\(유\)|유한회사|\(사\)|\(.*?\)|\[.*?\]")
TAIL = re.compile(r"(채용|그룹|recruit(ing)?|careers?|talent)$")
ENG_LEGAL = re.compile(r"\b(co|corp|corporation|inc|ltd|limited|company|holdings?)\b\.?", re.I)
LETTERS = [("더블유", "w"), ("에이치", "h"), ("에이", "a"), ("에프", "f"), ("에스", "s"), ("에너", None), ("엑스", "x"),
           ("브이", "v"), ("와이", "y"), ("케이", "k"), ("제이", "j"), ("아이", "i"), ("엘", "l"), ("엠", "m"),
           ("엔", "n"), ("비", "b"), ("씨", "c"), ("디", "d"), ("지", "g"), ("피", "p"), ("큐", "q"), ("알", "r"),
           ("티", "t"), ("유", "u"), ("오", "o"), ("이", "e")]


def _letters_steps(s):
    """앞쪽 알파벳 이름 음절을 하나씩 바꿔 가며 (바꾼 알파벳, 원문에서 끝난 위치) 목록을 돌려준다."""
    steps, out, i = [], "", 0
    while i < len(s):
        for k, v in LETTERS:
            if s.startswith(k, i):
                if v is None:
                    return steps
                out += v
                i += len(k)
                steps.append((out, i))
                break
        else:
            break
    return steps


def _letters_prefix(s):
    out, i = "", 0
    while i < len(s):
        for k, v in LETTERS:
            if s.startswith(k, i):
                if v is None:  # '에너지' 같은 일반 단어 시작은 멈춤
                    return out, i
                out += v
                i += len(k)
                break
        else:
            break
    return out, i


def base(s):
    s = LEGAL.sub("", s or "")
    s = ENG_LEGAL.sub(" ", s)  # 공백을 지우기 전에 영어 법인 표기부터 (Co., Ltd., Corp)
    s = re.sub(r"[^\w가-힣]", "", s).lower()
    s = TAIL.sub("", s)
    return s


def key(s):
    b = base(s)
    lat, i = _letters_prefix(b)
    if len(lat) >= 2 and i < len(b) + 1:
        b = lat + b[i:]
    return b


def variants(s):
    """같은 회사일 수 있는 키 후보들. 약자 변환 길이를 하나로 정하지 않는다(엘지유플러스: lg유플러스 / lgu플러스)."""
    b = base(s)
    out = {b} if b else set()
    for lat, i in _letters_steps(b):
        if len(lat) >= 2:
            out.add(lat + b[i:])
    return out


def build_aliases(con):
    """{alias_key: canonical_key}"""
    alias = {}
    # 1) 채용 플랫폼 호스트명 → 회사명
    host_names = defaultdict(Counter)
    for src, url, org, raw in con.execute("SELECT source, url, org, raw FROM postings WHERE source IN ('work24_gongchae','alio_api','alio_gap')"):
        u = url
        if src != "work24_gongchae":
            m = re.search(r'"srcUrl":\s*"([^"]+)"', raw or "")
            u = m.group(1) if m else None
        m = re.match(r"https?://([a-z0-9-]+)\.(recruiter\.co\.kr|career\.greetinghr\.com)", (u or "").lower())
        if m and org:
            host_names[m.group(1)][key(org)] += 1
    for slug, cnt in host_names.items():
        alias[key(slug)] = cnt.most_common(1)[0][0]
    # 2) OpenDART 영문명 → 한글명
    p = ROOT / "data" / "dart_corpcode.xml"  # 선택: OpenDART 회사 목록을 받아 두면 영문명 별칭이 늘어난다
    if p.exists():
        pairs = []
        for x in ET.parse(p).getroot().iter("list"):
            ko, en = x.findtext("corp_name") or "", x.findtext("corp_eng_name") or ""
            ke, kk = key(en), key(ko)
            if ke and kk and ke != kk and len(ke) >= 4 and re.search(r"[a-z]", ke):
                pairs.append((ke, kk))
        cnt = Counter(ke for ke, _ in pairs)
        for ke, kk in pairs:
            if cnt[ke] == 1:  # 영문명이 한 회사에만 쓰일 때만 (흔한 영어 이름 오연결 방지)
                alias.setdefault(ke, kk)
    # 별칭이 다시 별칭을 가리키면 끝까지 따라간다
    for k in list(alias):
        seen = set()
        v = alias[k]
        while v in alias and v not in seen:
            seen.add(v)
            v = alias[v]
        alias[k] = v
    return alias


def canonical(org, alias):
    k = key(org)
    return alias.get(k, k)


def keys(org, alias):
    """중복 묶기 후보 키 집합: 모든 변형 + 그 변형의 별칭."""
    out = set()
    for v in variants(org):
        out.add(v)
        if v in alias:
            out.add(alias[v])
    return out


if __name__ == "__main__":
    from .config import DB_PATH
    con = sqlite3.connect(DB_PATH)
    a = build_aliases(con)
    print("aliases", len(a))
    for s in ["bkr", "k-water", "엘에스이", "LSE", "에스케이텔레콤", "SK telecom", "SK broadband", "에이치에스효성", "HS효성", "애경산업 채용",
              "에스케이그룹 (SK)", "kt cloud", "케이티클라우드", "(주)세스코", "씨제이푸드빌", "CJ푸드빌", "LG유플러스", "엘지유플러스", "이노션", "에너지공단"]:
        print(f"  {s:16s} → keys {sorted(keys(s, a))}")
