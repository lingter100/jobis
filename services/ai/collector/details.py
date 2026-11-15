"""공고 원문 수집.  python -m collector.details [--limit N] [--source 출처] [--workers N] [--capture]

자소설닷컴처럼 공고 창 안에서 원문을 바로 보여 주기 위해 공고마다 원문 HTML을 그대로 가져와 저장한다
(posting_details). 원문 안의 이미지는 회사가 올린 원본 파일 주소를 그대로 쓴다 → 잘리지 않고 원래 해상도.

가져오는 방법 (빠른 순서)
1. HTTP만으로 (original.py): 고용24(안에 실린 사람인·잡코리아 등 원래 공고 포함)·잡알리오. 공고당 0.1~0.3초.
2. 목록 데이터·상세 API: 카카오(목록 데이터), 랠릿(상세 API, 지원서 질문 포함).
3. 브라우저: 화면을 자바스크립트로 그리는 사이트(LG·KT·한화·삼성 등). 본문 영역은 extract_content.js로 찾는다.

- 화면 캡처(--capture)는 기본으로 하지 않는다. 원문 HTML로 보여 줄 수 없는 사이트를 위한 선택 기능이다
  (data/posting_images/, capture_prep.js, CAPTURE_VERSION).
- robots.txt가 막은 주소는 열지 않고 blocked로 남긴다. 같은 호스트는 1초 이상 간격.
- 저장 전에 HTML은 허용한 태그·속성만 남긴다(sanitize).
- 진행 중인 공고부터, 최근 공고부터 받는다.
- 가져오는 규칙을 고쳐 결과가 달라지면 CONTENT_VERSION을 올린다 → 다음 수집 때 옛 규칙으로 가져온 공고만 다시 가져온다.
"""
import argparse
import asyncio
import json
import re
import threading
import time
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

from . import browser_network, db, net, original
from .config import DB_PATH, MIN_INTERVAL_SEC, USER_AGENT


def _script(name):
    lines = Path(__file__).with_name(name).read_text(encoding="utf-8").splitlines()
    return "\n".join(line for line in lines if not line.startswith("//"))


EXTRACT_JS = _script("extract_content.js")
CAPTURE_PREP_JS = _script("capture_prep.js")
# 페이지 끝까지 천천히 내려 지연 로딩 이미지·스크롤 애니메이션을 띄운 뒤 맨 위로 돌아온다
SCROLL_JS = """async () => {
  for (let y = 0; y < document.body.scrollHeight && y < 30000; y += 700) {
    window.scrollTo(0, y);
    await new Promise(r => setTimeout(r, 100));
  }
  window.scrollTo(0, 0);
}"""
# 본문 안 이미지가 모두 불러와질 때까지(최대 8초) 기다린다
WAIT_IMAGES_JS = """async () => {
  const node = document.querySelector("[data-b103-content]") || document.body;
  const pending = [...node.querySelectorAll("img")].filter(i => !i.complete);
  pending.forEach(i => i.setAttribute("loading", "eager"));
  await Promise.race([
    Promise.all(pending.map(i => new Promise(r => { i.addEventListener("load", r); i.addEventListener("error", r); }))),
    new Promise(r => setTimeout(r, 8000)),
  ]);
}"""
SPLIT = "@@SPLIT@@"
IMAGE_DIR = DB_PATH.parent / "posting_images"
MAX_CAPTURE_HEIGHT = 20000  # 이보다 긴 영역은 본문을 잘못 찾은 것으로 보고 찍지 않는다
CAPTURE_WIDTH = 1100
MAX_CAPTURE_WIDTH = 1600
EMBEDDED_MIN_WEIGHT = 500  # iframe 공고를 원래 공고로 볼 최소 무게 (광고·지도 iframe은 이보다 가볍다)
MAX_FRAME_DEPTH = 3  # 공고 iframe 안의 iframe을 따라 들어가는 최대 깊이


def image_path(posting_id) -> Path:
    return IMAGE_DIR / f"{posting_id}.jpg"
MIN_TEXT = 40  # 이보다 짧고 이미지도 없으면 본문을 못 찾은 것으로 본다

SCHEMA = """
CREATE TABLE IF NOT EXISTS posting_details (
  posting_id INTEGER PRIMARY KEY,
  status TEXT NOT NULL,      -- ok, empty(본문을 못 찾음), blocked(robots), error
  html TEXT, error TEXT,
  fetched_at TEXT NOT NULL
);
-- 출처가 공개한 지원서 질문(자소서 문항). 지금은 랠릿 상세 API의 freeQuestions
CREATE TABLE IF NOT EXISTS posting_questions (
  posting_id INTEGER PRIMARY KEY,
  questions TEXT NOT NULL    -- JSON [{"question": str, "maxLength": int}]  maxLength 0 = 제한 미표기
);
-- 원문 캡처 기록. version이 CAPTURE_VERSION보다 낮으면 다음 수집 때 다시 찍는다
CREATE TABLE IF NOT EXISTS posting_captures (
  posting_id INTEGER PRIMARY KEY,
  version INTEGER NOT NULL,
  width INTEGER, height INTEGER,
  error TEXT,                -- 찍지 못한 이유 (성공이면 NULL)
  captured_at TEXT NOT NULL
);
"""

# 원문 가져오기 규칙 버전. original.py·extract_content.js·sanitize를 고쳐 저장되는 원문이 달라지면 올린다.
# 올리면 다음 수집이 옛 규칙으로 가져온 공고만 다시 가져온다.
#   1: 브라우저로 본문 영역 HTML (고용24에서 사람인·잡코리아 원래 공고가 빠지고 요약만 남는 경우가 있었음)
#   2: HTTP로 원문 그대로 (고용24 안의 원래 공고 iframe을 따라가 원본 이미지·글 그대로)
#   3: 랠릿 자유 양식 content와 명시적으로 삭제된 사전 질문 반영
CONTENT_VERSION = 3

# 캡처 규칙 버전. extract_content.js·capture_prep.js·_capture를 고쳐 캡처 결과가 달라지면 올린다.
# 올리면 다음 수집(collector.run 또는 collector.details)이 옛 버전으로 찍은 공고만 다시 찍는다.
#   1: 첫 캡처 (고용24 iframe 겹침, 사람인 메인 이미지 누락 등 문제 있음)
#   2: iframe 공고 직접 열기(중첩 포함), 본문 안 내용 블록을 이름만 보고 빼지 않음, 0 높이 표 유지,
#      표·제목 가중치, 본문 안 스크롤 상자 펼치기, 지연 로딩 이미지 기다리기
CAPTURE_VERSION = 2
# 이보다 짧은 캡처는 본문을 일부만 찍었을 수 있어 --report에서 따로 보여 준다
SHORT_CAPTURE_HEIGHT = 400

# --- 정화: 허용한 태그·속성만 남긴다 ---
ALLOWED = {"p", "br", "div", "span", "ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
           "caption", "colgroup", "col", "strong", "b", "em", "i", "u", "s", "h1", "h2", "h3", "h4", "h5", "h6",
           "img", "a", "hr", "dl", "dt", "dd", "blockquote", "pre", "section", "article", "sup", "sub", "small"}
VOID = {"br", "img", "hr", "col"}
DROP_WITH_CONTENT = {"script", "style", "noscript", "iframe", "object", "embed", "svg", "math", "template",
                     "button", "select", "textarea", "form", "head", "title"}
SAFE_URL = re.compile(r"^https?://", re.IGNORECASE)


class _Sanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.stack, self.skip = [], [], 0

    def handle_starttag(self, tag, attrs):
        if tag in DROP_WITH_CONTENT:
            if tag not in VOID:
                self.skip += 1
            return
        if self.skip or tag not in ALLOWED:
            return
        a = dict(attrs)
        keep = []
        if tag == "img":
            src = a.get("src") or ""
            if not SAFE_URL.match(src) or SITE_ICON.search(src):
                return
            # https 화면에서 http 이미지는 브라우저가 막는다 → https로 바꾼다 (채용 사이트 이미지 서버는 대부분 둘 다 받는다)
            if src.lower().startswith("http://"):
                src = "https://" + src[7:]
            keep += [("src", src), ("alt", a.get("alt") or ""), ("loading", "lazy"), ("decoding", "async"),
                     ("referrerpolicy", "no-referrer")]
        elif tag == "a":
            href = a.get("href") or ""
            if SAFE_URL.match(href):
                keep += [("href", href), ("target", "_blank"), ("rel", "noreferrer noopener")]
        elif tag in ("td", "th"):
            keep += [(k, a[k]) for k in ("colspan", "rowspan") if (a.get(k) or "").isdigit()]
        self.out.append("<" + tag + "".join(f' {k}="{escape(v, quote=True)}"' for k, v in keep) + ">")
        if tag not in VOID:
            self.stack.append(tag)

    def handle_endtag(self, tag):
        if tag in DROP_WITH_CONTENT:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip or tag not in ALLOWED or tag in VOID or tag not in self.stack:
            return
        while self.stack:
            t = self.stack.pop()
            self.out.append(f"</{t}>")
            if t == tag:
                break

    def handle_data(self, data):
        if not self.skip:
            self.out.append(escape(data, quote=False))

    def result(self):
        self.out += [f"</{t}>" for t in reversed(self.stack)]
        html = "".join(self.out)
        html = re.sub(r"(<(p|div|span)>\s*</\2>\s*)+", "", html)  # 빈 문단 정리
        return html.strip()


# 공고 내용이 아닌 채용 사이트 화면 장식 (고용24 복리후생 아이콘·정보제공처 로고 등). 공고마다 20장씩 느린 서버에서 받아 열기가 늦어졌다
SITE_ICON = re.compile(r"^https?://www\.work24\.go\.kr/wk/static/images/", re.IGNORECASE)
_STORED_ICON = re.compile(r'<img[^>]*\ssrc="https?://www\.work24\.go\.kr/wk/static/images/[^"]*"[^>]*>', re.IGNORECASE)


def slim(html):
    """이미 저장한 원문에도 같은 규칙을 적용한다 (내려줄 때): 화면 장식 이미지를 빼고 이미지를 비동기로 그린다."""
    if not html:
        return html
    html = _STORED_ICON.sub("", html)
    return re.sub(r'<img(?![^>]*\sdecoding=)', '<img decoding="async"', html)


def sanitize(html: str) -> str:
    s = _Sanitizer()
    s.feed(html or "")
    s.close()
    return s.result()


def text_of(html: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", html or "")).strip()


def has_content(html: str) -> bool:
    return len(text_of(html)) >= MIN_TEXT or "<img" in html


# --- 브라우저 없이 본문을 만들 수 있는 출처 ---
def _sections(pairs):
    return "".join(f"<h3>{escape(title)}</h3>{body}" for title, body in pairs if body and str(body).strip())


def from_raw(source, raw):
    # 데모데이 목록의 description은 200자로 잘려 있어 쓰지 않고 상세 페이지를 연다
    if source == "group:kakao":
        return _sections([("소개", raw.get("introduction")), ("업무 내용", raw.get("workContentDesc")),
                          ("자격 요건", raw.get("qualification")), ("전형 절차", raw.get("jobOfferProcessDesc"))])
    if source == "group:hd":  # 공고별 주소가 없는 단일 페이지 앱이라 목록 응답의 본문을 쓴다
        return raw.get("contents")
    return None


def rallit_detail(source_id):
    r = net.get(f"https://b2c-api.rallit.com/client/api/v1/position/{source_id}")
    r.raise_for_status()
    d = r.json().get("data") or {}
    html = _sections([("소개", d.get("description")), ("주요 업무", d.get("responsibilities")),
                      ("자격 요건", d.get("basicQualifications")), ("우대 사항", d.get("preferredQualifications")),
                      ("혜택 및 복지", d.get("benefits")), ("기타", d.get("additionalComments"))])
    # 자유 양식 공고는 개별 필드 대신 content에 원문을 넣는다.
    # 정형 본문이 충분하면 유지하고, 빈 서식일 때만 자유 양식 본문을 사용한다.
    freeform = d.get("content")
    if not has_content(sanitize(html)) and isinstance(freeform, str) and has_content(sanitize(freeform)):
        html = freeform
    return html, d


# --- 저장 ---
def connect():
    con = db.connect()
    con.executescript(SCHEMA)
    # 원문 규칙 버전 칸 (없던 시절에 저장된 원문은 1)
    if "version" not in {r[1] for r in con.execute("PRAGMA table_info(posting_details)")}:
        con.execute("ALTER TABLE posting_details ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
        con.commit()
    return con


def save(con, posting_id, status, html=None, error=None):
    con.execute("INSERT INTO posting_details(posting_id,status,html,error,fetched_at,version) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(posting_id) DO UPDATE SET status=excluded.status, html=excluded.html, "
                "error=excluded.error, fetched_at=excluded.fetched_at, version=excluded.version",
                (posting_id, status, html, (error or "")[:300] or None, db.now(), CONTENT_VERSION))


LENGTH_LIMIT = re.compile(r"(\d[\d,]*)\s*자")


def question_items(texts):
    """질문 글 목록 → [{"question", "maxLength"}]. 글 안의 "500자" 같은 표기를 글자 수 제한으로 읽는다."""
    out = []
    for t in texts:
        t = re.sub(r"\s+", " ", str(t or "")).strip()
        if not t:
            continue
        limits = [int(m.replace(",", "")) for m in LENGTH_LIMIT.findall(t)]
        out.append({"question": t, "maxLength": max(limits) if limits else 0})
    return out


def save_questions(con, posting_id, items):
    con.execute("INSERT INTO posting_questions(posting_id, questions) VALUES(?,?) "
                "ON CONFLICT(posting_id) DO UPDATE SET questions=excluded.questions",
                (posting_id, json.dumps(items, ensure_ascii=False)))


def get_questions(con, posting_ids):
    """{posting_id: [{"question", "maxLength"}]}"""
    if not posting_ids:
        return {}
    con.executescript(SCHEMA)
    q = ",".join("?" * len(posting_ids))
    return {pid: json.loads(js) for pid, js in
            con.execute(f"SELECT posting_id, questions FROM posting_questions WHERE posting_id IN ({q})",
                        list(posting_ids))}


def get(con, posting_ids):
    """{posting_id: (status, html)}"""
    if not posting_ids:
        return {}
    con.executescript(SCHEMA)
    q = ",".join("?" * len(posting_ids))
    return {pid: (st, html) for pid, st, html in
            con.execute(f"SELECT posting_id, status, html FROM posting_details WHERE posting_id IN ({q})",
                        list(posting_ids))}


def record_capture(con, posting_id, error=None, width=None, height=None):
    con.execute("INSERT INTO posting_captures(posting_id, version, width, height, error, captured_at) VALUES(?,?,?,?,?,?) "
                "ON CONFLICT(posting_id) DO UPDATE SET version=excluded.version, width=excluded.width, "
                "height=excluded.height, error=excluded.error, captured_at=excluded.captured_at",
                (posting_id, CAPTURE_VERSION, width, height, (error or "")[:300] or None, db.now()))


def needs_capture(version, error, has_file, retry_errors=False):
    """다시 찍어야 하는가: 찍은 적 없음 / 옛 규칙으로 찍음 / 파일이 사라짐 / (재시도 요청 시) 실패했던 공고."""
    if version is None or version < CAPTURE_VERSION:
        return True
    if error:
        return retry_errors
    return not has_file


def needs_content(status, version, retry_errors=False, fetched_at=None, changed_at=None, refresh_before=None):
    """원문을 (다시) 가져와야 하는가.
    가져온 적 없음 / 옛 규칙 / 받은 뒤 공고가 바뀜(마감일·제목) / refresh_before보다 오래 전에 받음 /
    (재시도 요청 시) 실패·빈 원문. robots.txt가 막은 공고는 다시 열지 않는다."""
    if status == "blocked":
        return False
    if status is None or (version or 1) < CONTENT_VERSION:
        return True
    if fetched_at and changed_at and changed_at > fetched_at:
        return True
    if fetched_at and refresh_before and fetched_at < refresh_before:
        return True
    return retry_errors and status in ("error", "empty")


def targets(con, source=None, limit=None, retry_errors=False, active_only=False, capture=False, refresh_days=None):
    """원문 HTML을 (다시) 가져와야 하거나, capture면 캡처를 (다시) 찍어야 하는 공고. 진행 중인 공고 → 최근 공고 순.
    active_only: 마감 전이거나 마감일이 없는 공고만 (매일 수집에서 지난 공고까지 받지 않도록).
    refresh_days: 원문을 받은 지 이 일수가 지나면 다시 받는다 (회사가 마감일은 그대로 두고 내용만 고친 경우 대비).
    반환: [(id, source, source_id, url, raw, need_html, need_image)]"""
    refresh_before = None
    if refresh_days:
        from datetime import datetime, timedelta
        refresh_before = (datetime.now() - timedelta(days=refresh_days)).isoformat(timespec="seconds")
    con = connect() if con is None else con
    con.executescript(SCHEMA)
    today = time.strftime("%Y%m%d")
    where = ["p.url LIKE 'http%'", "COALESCE(d.status, '') != 'blocked'"]
    args = []
    if source:
        where.append("(p.source = ? OR p.source LIKE ?)")
        args += [source, f"{source}:%"]
    if active_only:
        where.append("COALESCE(p.due_date, '99999999') >= ?")
        args.append(today)
    sql = ("SELECT p.id, p.source, p.source_id, p.url, p.raw, d.status, d.version, c.version, c.error, "
           "d.fetched_at, p.changed_at FROM postings p "
           "LEFT JOIN posting_details d ON d.posting_id = p.id "
           "LEFT JOIN posting_captures c ON c.posting_id = p.id WHERE " + " AND ".join(where) +
           " ORDER BY (COALESCE(p.due_date, '99999999') >= ?) DESC, p.last_seen DESC, p.id DESC")
    args.append(today)
    have_image = {int(p.stem) for p in IMAGE_DIR.glob("*.jpg")} if capture and IMAGE_DIR.exists() else set()
    out = []
    for pid, src, sid, url, raw, status, content_version, version, cap_error, fetched_at, changed_at \
            in con.execute(sql, args):
        need_html = needs_content(status, content_version, retry_errors, fetched_at, changed_at, refresh_before)
        need_image = capture and (status in (None, "ok") or retry_errors) and \
            needs_capture(version, cap_error, pid in have_image, retry_errors)
        if need_html or need_image:
            out.append((pid, src, sid, url, raw, need_html, need_image))
            if limit and len(out) >= limit:
                break
    return out


def fill_without_browser(con, rows, on_result=None):
    """목록 데이터·상세 API로 본문 HTML을 받을 수 있는 공고를 먼저 채운다.
    브라우저로 열어야 하는 공고(본문 HTML이 아직 없거나 캡처가 필요한 공고)를 (id, url, need_html, need_image)로 돌려준다."""
    on_result = on_result or (lambda pid, status, html, err: save(con, pid, status, html, err))
    rest = []
    for pid, source, source_id, url, raw_text, need_html, need_image in rows:
        if need_html:
            try:
                raw = json.loads(raw_text) if raw_text else {}
            except json.JSONDecodeError:
                raw = {}
            try:
                if source == "rallit":
                    html, d = rallit_detail(source_id)
                    # 명시적인 빈 목록은 문항 삭제다. 필드 누락·요청 실패는 삭제로 추정하지 않는다.
                    if isinstance(d.get("freeQuestions"), list):
                        questions = question_items(q.get("content") for q in d["freeQuestions"])
                        save_questions(con, pid, questions)
                else:
                    html = from_raw(source, raw if isinstance(raw, dict) else {})
                if html is None:
                    try:
                        html = original.fetch(source, url)
                    except original.NotHandled:
                        html = None  # 브라우저로 읽는다
                if html is not None:
                    html = sanitize(html)
                    on_result(pid, "ok" if has_content(html) else "empty", html, None)
                    need_html = False
            except net.Disallowed as e:
                on_result(pid, "blocked", None, str(e))
                need_html = need_image = False
            except Exception as e:  # 한 공고 실패가 전체를 멈추지 않게 기록만 한다
                on_result(pid, "error", None, str(e))
                need_html = False
        if need_html or need_image:
            rest.append((pid, url, need_html, need_image))
    con.commit()
    return rest


# --- 브라우저 수집 ---
class _HostGate:
    """같은 호스트 요청 사이에 최소 간격을 둔다 (비동기 작업자 공용)."""

    def __init__(self):
        self.locks, self.last = {}, {}

    async def wait(self, url):
        host = urlparse(url).netloc
        lock = self.locks.setdefault(host, asyncio.Lock())
        async with lock:
            gap = MIN_INTERVAL_SEC - (time.monotonic() - self.last.get(host, 0))
            if gap > 0:
                await asyncio.sleep(gap)
            self.last[host] = time.monotonic()


def _first_line(e):
    """예외 메시지 첫 줄. 메시지가 비어 있으면 예외 종류 이름을 쓴다 (빈 메시지로 수집이 멈추지 않게)."""
    lines = str(e).splitlines()
    return (lines[0] if lines else type(e).__name__)[:200]


async def _open(page, url):
    try:
        await page.goto(url, wait_until="networkidle", timeout=30000)
    except Exception:
        await page.wait_for_load_state("domcontentloaded", timeout=10000)
    await page.wait_for_timeout(1500)
    if page.url.startswith("http") and not net.allowed(page.url):
        raise net.Disallowed(f"redirected to disallowed {page.url}")
    for frame in page.frames:
        try:
            await frame.evaluate(SCROLL_JS)
        except Exception:
            continue


async def _extract(page, whole_page=False, main_only=False):
    """본문 HTML과 본문이 있는 프레임. 프레임마다 찾아 가장 무거운 것을 고른다.
    whole_page: 다른 사이트의 공고를 iframe 주소로 직접 연 경우. 그 페이지 전체가 공고라 안으로 내려가지 않는다
    (사람인 공고에서 회사 소개 한 칸만 찍히던 문제).
    main_only: 바깥 페이지에서만 찾는다 (iframe 공고를 robots.txt 때문에 열 수 없을 때 바깥 요약을 찍는 용도)."""
    if whole_page:
        for frame in page.frames:
            try:
                await frame.evaluate("() => { window.__b103WholePage = true; }")
            except Exception:
                continue
    found = []
    for frame in [page.main_frame] if main_only else page.frames:
        try:
            weight, html, _ = (await frame.evaluate(EXTRACT_JS)).split(SPLIT, 2)
        except Exception:
            continue
        found.append((float(weight), html, frame))
    # 바깥 페이지가 다른 사이트의 공고를 iframe으로 싣는 경우(고용24 안의 사람인·잡코리아 공고)
    # iframe 쪽이 원래 공고이고 바깥은 요약표다 → iframe에 내용이 충분하면 그쪽을 고른다
    embedded = [f for f in found if f[2] is not page.main_frame and f[0] >= EMBEDDED_MIN_WEIGHT]
    best = max(embedded or found, key=lambda f: f[0], default=(0.0, "", None))
    # 고르지 않은 프레임의 표시는 지워야 캡처가 엉뚱한 곳을 찍지 않는다
    for frame in page.frames:
        if frame is not best[2]:
            try:
                await frame.evaluate(UNMARK_JS)
            except Exception:
                continue
    return best[1], best[2]


UNMARK_JS = "() => document.querySelectorAll('[data-b103-content]').forEach(e => e.removeAttribute('data-b103-content'))"


async def _capture(page, frame, posting_id):
    """본문 영역을 원래 모습 그대로 찍어 JPEG로 저장한다.
    반환: (실패 이유 또는 None, 너비, 높이)"""
    if frame is None:
        return "본문을 찾지 못함", None, None
    state = await frame.evaluate(CAPTURE_PREP_JS)
    if state != "ok":
        return f"캡처 준비 실패({state})", None, None
    # 펼친 뒤 페이지가 길어져 아직 안 불러온 지연 로딩 이미지가 있다 → 다시 끝까지 내리고 이미지가 다 뜰 때까지 기다린다
    try:
        await frame.evaluate(SCROLL_JS)
        await frame.evaluate(WAIT_IMAGES_JS)
    except Exception:
        pass
    # 창보다 넓은 페이지(고용24는 최소 1400px)는 캡처가 옆으로 잘리고 밀린다 → 창을 페이지 너비로 넓혀 찍는다
    page_width = await page.evaluate("() => document.documentElement.scrollWidth")
    if page_width > CAPTURE_WIDTH:
        await page.set_viewport_size({"width": min(page_width, MAX_CAPTURE_WIDTH), "height": 900})
    # 스크롤하면 모양이 바뀌는 페이지(스크롤 시 고정되는 탭 등)가 있어, 맨 위에서 위치를 재고
    # 스크롤 없이 전체 페이지 캡처에서 그 영역만 잘라 낸다
    for f in (page.main_frame, frame):
        await f.evaluate("() => window.scrollTo(0, 0)")
    await page.wait_for_timeout(400)
    box = await frame.locator("[data-b103-content]").first.bounding_box()
    if not box or box["height"] < 50:
        return "본문 영역이 비어 있음", None, None
    if box["height"] > MAX_CAPTURE_HEIGHT:
        return f"본문 영역이 너무 김({int(box['height'])}px)", None, None
    clip = {"x": max(0, box["x"]), "y": max(0, box["y"]), "width": box["width"], "height": box["height"]}
    IMAGE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = image_path(posting_id).with_suffix(".tmp")
    await page.screenshot(path=str(tmp), type="jpeg", quality=75, full_page=True, clip=clip, timeout=20000)
    tmp.replace(image_path(posting_id))  # 다 찍은 뒤에만 보이게 한다
    return None, int(box["width"]), int(box["height"])


# 브라우저 한 페이지를 여는 데 이보다 오래 걸리면 그 공고만 오류로 넘긴다 (멈춘 페이지 하나가 전체를 붙잡지 않게)
PAGE_TIMEOUT_SEC = 90


async def _browser_fill(items, workers, on_result, on_image=None, deadline=None):
    from playwright.async_api import async_playwright
    gate = _HostGate()
    queue = asyncio.Queue()
    for it in items:
        queue.put_nowait(it)
    on_image = on_image or (lambda pid, err, width=None, height=None: None)

    async with async_playwright() as p:
        browser = await browser_network.launch_async(p.chromium)
        context = await browser.new_context(user_agent=f"Mozilla/5.0 (compatible; {USER_AGENT})",
                                            viewport={"width": CAPTURE_WIDTH, "height": 900})

        async def worker():
            page = await context.new_page()
            while not queue.empty():
                if deadline and time.time() > deadline:
                    break  # 남은 공고는 다음 실행이 받는다 (화면에서 열면 그 자리에서도 받는다)
                pid, url, need_html, need_image = queue.get_nowait()
                if not await asyncio.to_thread(net.allowed, url):
                    on_result(pid, "blocked", None, "robots.txt")
                    continue
                await gate.wait(url)
                try:
                    # 앞 페이지 캡처에서 넓힌 창을 원래 너비로 되돌린다
                    await page.set_viewport_size({"width": CAPTURE_WIDTH, "height": 900})
                    await asyncio.wait_for(_open(page, url), PAGE_TIMEOUT_SEC)
                    html, frame = await asyncio.wait_for(_extract(page), PAGE_TIMEOUT_SEC)
                    if need_html:
                        html = sanitize(html)
                        on_result(pid, "ok" if has_content(html) else "empty", html, None)
                    if need_image:
                        try:
                            # 본문이 다른 사이트의 iframe 안에 있으면(고용24 안의 잡코리아 공고 등) 바깥 페이지와
                            # 겹쳐 찍히므로, 그 iframe 주소를 직접 열어 원래 공고 페이지를 찍는다.
                            # 사람인처럼 그 안에 회사가 쓴 공고 iframe이 또 있으면 한 번 더 들어간다.
                            for _depth in range(MAX_FRAME_DEPTH):
                                if frame is None or frame is page.main_frame or not frame.url.startswith("http"):
                                    break
                                inner = frame.url
                                if not await asyncio.to_thread(net.allowed, inner):
                                    # 원래 공고 사이트가 직접 수집을 막았다 → 열지 않고, 바깥 페이지의 요약만 찍는다
                                    # (본문 안 iframe은 캡처에서 빠진다)
                                    _, frame = await _extract(page, main_only=True)
                                    break
                                await gate.wait(inner)
                                await _open(page, inner)
                                _, frame = await _extract(page, whole_page=True)
                            on_image(pid, *await _capture(page, frame, pid))
                        except Exception as e:
                            on_image(pid, _first_line(e))
                except Exception as e:
                    if need_html:
                        on_result(pid, "error", None, str(e))
                    else:
                        on_image(pid, _first_line(e))
                    await page.close()
                    page = await context.new_page()  # 페이지가 망가졌을 수 있어 새로 연다
            await page.close()

        await asyncio.gather(*(worker() for _ in range(workers)))
        await browser.close()


def fetch_one(con, posting_id, capture=False):
    """API가 원문 없는 공고를 열었을 때 그 자리에서 한 건 받는다. 고용24 등은 HTTP라 1초 안에 끝난다."""
    row = con.execute("SELECT id, source, source_id, url, raw FROM postings WHERE id=?", (posting_id,)).fetchone()
    if not row:
        return None
    detail = con.execute("SELECT status, version FROM posting_details WHERE posting_id=?", (posting_id,)).fetchone()
    need_html = needs_content(*(detail or (None, None)))
    need_image = False
    if capture:
        cap = con.execute("SELECT version, error FROM posting_captures WHERE posting_id=?", (posting_id,)).fetchone()
        need_image = needs_capture(*(cap or (None, None)), image_path(posting_id).exists())
    if not (need_html or need_image):
        return get(con, [posting_id]).get(posting_id)
    rows = [(*row, need_html, need_image)]
    rest = fill_without_browser(con, rows)
    if rest:
        results, captures = [], []
        asyncio.run(_browser_fill(rest, 1, lambda *r: results.append(r), lambda *c: captures.append(c)))
        for pid, status, html, err in results:
            save(con, pid, status, html, err)
        for c in captures:
            record_capture(con, *c)
        con.commit()
    return get(con, [posting_id]).get(posting_id)


HTTP_SOURCES = set(original.HANDLERS) | {"rallit", "group:kakao", "group:hd"}


def _uses_browser(row, capture):
    """브라우저가 필요한 공고: HTTP·API로 원문을 못 받는 출처이거나, 캡처를 찍어야 하는 경우."""
    source, need_image = row[1], row[6]
    return (capture and need_image) or (source not in HTTP_SOURCES and source.split(":")[0] not in HTTP_SOURCES)


def run(con=None, source=None, limit=None, workers=4, retry_errors=False, active_only=False, capture=False,
        refresh_days=None, budget_sec=None):
    """budget_sec: 브라우저로 읽는 공고는 이 시간이 지나면 새로 열지 않는다 (매일 실행이 다음 단계로 넘어가게)."""
    con = con or connect()
    started, t0 = db.now(), time.time()
    deadline = t0 + budget_sec if budget_sec else None
    rows = targets(con, source, limit, retry_errors, active_only, capture, refresh_days)
    browser_rows = [r for r in rows if _uses_browser(r, capture)]
    http_rows = [r for r in rows if not _uses_browser(r, capture)]
    print(f"[details] 대상 {len(rows)}건 (HTTP {len(http_rows)}, 브라우저 {len(browser_rows)}, "
          f"캡처 {sum(r[6] for r in rows)})", flush=True)
    counts = {"ok": 0, "empty": 0, "blocked": 0, "error": 0, "image": 0, "image_fail": 0}
    done = [0]
    lock = threading.Lock()

    def progress():
        done[0] += 1
        if done[0] % 100 == 0:
            print(f"[details] {done[0]}/{len(rows)} {counts} {time.time() - t0:.0f}s", flush=True)

    def make_callbacks(c):
        def on_result(pid, status, html, err):
            with lock:
                save(c, pid, status, html, err)
                # 바로 커밋한다. 쓰기 잠금을 오래 잡으면 API의 즉석 원문 저장이 기다리다 시간 초과된다
                c.commit()
                counts[status] += 1
                progress()

        def on_image(pid, err, width=None, height=None):
            with lock:
                record_capture(c, pid, err, width, height)
                c.commit()
                counts["image_fail" if err else "image"] += 1
                progress()
        return on_result, on_image

    # 브라우저가 필요한 사이트는 따로 돌려, 수가 많은 고용24(HTTP)를 기다리지 않게 한다
    def browser_job():
        bcon = connect()  # SQLite 연결은 스레드마다 따로
        on_result, on_image = make_callbacks(bcon)
        rest = fill_without_browser(bcon, browser_rows, on_result)
        if rest:
            asyncio.run(_browser_fill(rest, workers, on_result, on_image, deadline))
        bcon.close()

    browser_thread = threading.Thread(target=browser_job, daemon=True)
    browser_thread.start()
    on_result, on_image = make_callbacks(con)
    # HTTP로 본문 영역을 못 찾은 공고(마감·삭제된 화면 등 모양이 다른 페이지)는 버리지 않고 브라우저로 다시 읽는다
    fallback = fill_without_browser(con, http_rows, on_result)
    browser_thread.join()
    if fallback:
        print(f"[details] HTTP로 못 읽은 {len(fallback)}건은 브라우저로 다시 읽습니다", flush=True)
        asyncio.run(_browser_fill(fallback, workers, on_result, on_image, deadline))
    con.commit()
    summary = dict(con.execute("SELECT status, COUNT(*) FROM posting_details GROUP BY status").fetchall())
    summary["captures"] = dict(con.execute(
        "SELECT CASE WHEN error IS NULL THEN 'ok' ELSE 'fail' END, COUNT(*) FROM posting_captures "
        "WHERE version = ? GROUP BY 1", (CAPTURE_VERSION,)).fetchall())
    db.log_run(con, "details", started, len(rows), counts["ok"] + counts["image"],
               counts["error"] + counts["image_fail"], note=json.dumps(summary, ensure_ascii=False))
    print(f"[details] 끝 {counts}, 누적 {summary}", flush=True)
    return {"targets": len(rows), **counts}


def report(con=None):
    """캡처 품질 점검: 버전별 수, 실패 이유, 일부만 찍혔을 수 있는 짧은 캡처.
    짧은 캡처를 눈으로 확인하고 규칙을 고친 뒤 CAPTURE_VERSION을 올리면 다음 수집 때 다시 찍힌다."""
    con = con or connect()
    print("캡처 버전별:", dict(con.execute("SELECT version, COUNT(*) FROM posting_captures GROUP BY version").fetchall()),
          f"(현재 규칙 {CAPTURE_VERSION})")
    print("실패 이유:")
    for err, n in con.execute("SELECT error, COUNT(*) FROM posting_captures WHERE error IS NOT NULL "
                              "GROUP BY error ORDER BY 2 DESC LIMIT 15"):
        print(f"  {n:5d}  {err}")
    rows = con.execute("SELECT c.posting_id, c.width, c.height, p.source, p.org, p.url FROM posting_captures c "
                       "JOIN postings p ON p.id = c.posting_id WHERE c.error IS NULL AND c.height < ? "
                       "ORDER BY c.height LIMIT 30", (SHORT_CAPTURE_HEIGHT,)).fetchall()
    print(f"짧은 캡처(높이 {SHORT_CAPTURE_HEIGHT}px 미만, 일부만 찍혔을 수 있음): {len(rows)}건 (최대 30건 표시)")
    for pid, w, h, src, org, url in rows:
        print(f"  {pid}  {w}x{h}  {src}  {org}  {image_path(pid)}  {url}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--limit", type=int)
    ap.add_argument("--source")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--retry-errors", action="store_true")
    ap.add_argument("--active-only", action="store_true", help="마감 전 공고만")
    ap.add_argument("--report", action="store_true", help="캡처 품질 점검만 출력")
    ap.add_argument("--capture", action="store_true", help="원문 화면 캡처도 찍는다 (기본은 원문 HTML만)")
    a = ap.parse_args()
    if a.report:
        report()
    else:
        run(source=a.source, limit=a.limit, workers=a.workers, retry_errors=a.retry_errors,
            active_only=a.active_only, capture=a.capture)
