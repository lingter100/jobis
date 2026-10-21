"""CJ 그룹 채용 (recruit.cj.net).

robots.txt: "User-agent: * / Allow: /" (전체 허용).
목록 화면(list.fo)이 스스로 POST searchNewGonggoList.fo 로 10건씩 JSON을 받아온다.
그 응답만 capture()로 읽고, 화면의 페이지 번호 링크(goPageMove)를 차례로 눌러 끝까지 넘긴다.
표시 총계: 응답의 tot_cnt (= 화면 "현재 총 N 건의 채용이 진행중 입니다").
주의: 이 총계에는 마감 직후 공고(zz_close_yn=Y, 화면 "마감" 표시)가 섞여 있다.
그래서 (1) 받은 전체 행 수 == tot_cnt 인지로 페이지 누락을 검사하고,
(2) expected 는 tot_cnt 에서 마감 표시 건을 뺀 진행 중 건수로 돌려준다.
"""
import re
from datetime import datetime, timedelta, timezone

from . import base

SITE = {"key": "cj", "name": "CJ", "home": "https://recruit.cj.net/recruit/ko/recruit/recruit/list.fo",
        "notes": "목록 화면이 받는 searchNewGonggoList.fo 응답을 capture, 화면 페이지 번호 클릭으로 전체 순회"}

LIST = SITE["home"]
DETAIL = {"1": "https://recruit.cj.net/recruit/ko/recruit/recruit/detail.fo?zz_jo_num={}",
          "2": "https://recruit.cj.net/recruit/ko/recruit/recruit/bestDetail.fo?direct=N&zz_jo_num={}"}
KST = timezone(timedelta(hours=9))


def _date(s, ms=None):
    if s and re.match(r"\d{4}\.\d{2}\.\d{2}", s):
        return s[:10].replace(".", "-")
    if ms:
        return datetime.fromtimestamp(ms / 1000, KST).strftime("%Y-%m-%d")
    return None


def _rows(got, seen_n):
    """capture 목록에서 아직 처리 안 한 응답들의 공고 행을 돌려준다."""
    out = []
    for g in got[seen_n:]:
        out.extend(g["json"].get("ds_newRecruitList") or [])
    return out


def collect(page):
    by_id, expected = {}, None
    with base.capture(page, r"searchNewGonggoList\.fo") as got:
        base.goto(page, LIST)
        if not base.wait_for(page, lambda: len(got) > 0):
            raise RuntimeError("CJ: 목록 응답(searchNewGonggoList.fo)을 받지 못함")
        done = 0
        cur = 1
        while True:
            rows = _rows(got, done)
            done = len(got)
            for r in rows:
                expected = r.get("tot_cnt", expected)
                by_id[str(r["zz_jo_num"])] = r
            if expected is None:
                raise RuntimeError("CJ: 응답에 tot_cnt 없음")
            if len(by_id) >= expected:
                break
            nxt = cur + 1
            link = page.locator(f'#recruitPageArea a[href="javascript:goPageMove({nxt});"]').first
            if link.count() == 0:
                break  # 더 넘길 페이지 없음
            base.throttle(LIST)
            link.click()
            if not base.wait_for(page, lambda: len(got) > done):
                raise RuntimeError(f"CJ: {nxt}페이지 응답을 받지 못함")
            cur = nxt
    if expected is None or len(by_id) < expected:
        raise RuntimeError(f"CJ: 목록 행 {len(by_id)}건 < 표시 총계 tot_cnt {expected}건 (페이지 누락)")
    closed = sum(1 for r in by_id.values() if r.get("zz_close_yn") == "Y")
    expected = expected - closed  # 화면 총계 중 '마감' 표시분 제외 = 진행 중 공고 수
    items = []
    for jo, r in by_id.items():
        if r.get("zz_close_yn") == "Y":
            continue
        items.append({
            "id": jo,
            "title": (r.get("zz_title") or "").strip(),
            "org": r.get("compnm"),
            "url": DETAIL.get(str(r.get("gubun")), DETAIL["1"]).format(jo),
            "posted": _date(r.get("zz_str_dt_str"), r.get("zz_str_dt")),
            "due": None if r.get("zz_till_hire") == "Y" else _date(r.get("zz_end_dt_str"), r.get("zz_end_dt")),
            "raw": r,
        })
    if not items:
        raise RuntimeError("CJ: 공고 0건 (목록 파싱 실패 의심)")
    if expected is not None and len(items) < expected:
        raise RuntimeError(f"CJ: 수집 {len(items)}건 < 표시 총계 {expected}건")
    return {"items": items, "expected": expected}
