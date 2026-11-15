"""공고 원문 이미지 중계·축소.

회사가 올린 공고 이미지가 수 MB(예: GS리테일 공고 PNG 10.4MB)라 원문을 여는 데 오래 걸렸다.
원문을 내려줄 때 이미지 주소를 이 서버의 /api/v1/images/<해시>.jpg 로 바꾸고, 처음 요청 때 원본을 한 번 받아
폭 MAX_WIDTH의 JPEG로 줄여 data/image_cache/에 둔다. 이후로는 그 파일을 바로 보낸다. 이미지를 누르면 원본이 열린다.

- 중계는 우리가 저장한 공고 원문에 들어 있던 주소만 한다(등록한 해시). 아무 주소나 대신 받아 주지 않는다.
- 그 주소도 공개 HTTPS 주소일 때만 받는다. 공고 원문은 외부에서 온 글이라, 내부 주소(127.0.0.1·사설망·클라우드 내부
  주소)를 이미지인 척 넣어 서버가 내부를 대신 조회하게 만들 수 있기 때문이다 (require_public).
- 매일 실행(warm)이 진행 중 공고 이미지 크기를 미리 보고, 큰 것(MIN_BYTES 이상)만 줄여 둔다.
  작은 이미지·실패한 이미지·GIF(움직이는 이미지)·SVG는 원래 주소를 그대로 쓴다 (중계를 거치면 오히려 한 번 더 기다린다).
"""
import hashlib
import io
import ipaddress
import queue
import re
import socket
import sqlite3
import ssl
import threading
from contextlib import closing, contextmanager
from urllib.parse import urljoin, urlsplit

from collector import db
from collector.company_logos import PinnedHTTPS, request_target
from collector.config import USER_AGENT

MAX_WIDTH = 1080
MAX_SOURCE_BYTES = 40 * 1024 * 1024
QUALITY = 80
IMG_SRC = re.compile(r'<img([^>]*?)\ssrc="(https://[^"]+)"([^>]*)>', re.IGNORECASE)
SKIP = re.compile(r"\.(gif|svg)(\?|$)", re.IGNORECASE)

MAX_REDIRECTS = 3

MIN_BYTES = 300 * 1024
SCHEMA = """CREATE TABLE IF NOT EXISTS image_proxy (
  hash TEXT PRIMARY KEY, url TEXT NOT NULL, created TEXT NOT NULL,
  bytes INTEGER,     -- 원본 크기 (warm이 확인)
  state TEXT         -- NULL(아직 모름) | small(원본 그대로) | ready(축소본 있음) | failed(원본 그대로)
)"""


def _ensure(con):
    con.execute(SCHEMA)
    have = {r[1] for r in con.execute("PRAGMA table_info(image_proxy)")}
    for column in ("bytes INTEGER", "state TEXT"):  # 크기·상태 칸이 없던 때 만든 표
        if column.split()[0] not in have:
            con.execute(f"ALTER TABLE image_proxy ADD COLUMN {column}")


def _hash(url):
    return hashlib.sha1(url.encode()).hexdigest()[:24]


def rewrite(con, html, base_url):
    """원문 HTML의 이미지 중 이미 줄여 둔 큰 이미지만 축소본 주소로 바꾸고(누르면 원본), 나머지는 원래 주소 그대로 둔다.
    처음 보는 이미지는 뒤에서 크기를 확인해 두어 다음에 연 사람부터 축소본을 받는다.
    (처음 보는 이미지를 바로 중계하면 첫 방문자가 원본 받기·줄이기를 기다려야 했다.)"""
    if not html:
        return html
    _ensure(con)
    urls = {_hash(m.group(2)): m.group(2) for m in IMG_SRC.finditer(html) if not SKIP.search(m.group(2))}
    if not urls:
        return html
    keys = list(urls)
    marks = ",".join("?" * len(keys))
    state = dict(con.execute(f"SELECT hash, state FROM image_proxy WHERE hash IN ({marks})", keys).fetchall())

    def swap(m):
        before, url, after = m.groups()
        key = _hash(url)
        if state.get(key) != "ready":
            return m.group(0)
        return (f'<a href="{url}" target="_blank" rel="noreferrer noopener">'
                f'<img{before} src="{base_url}api/v1/images/{key}.jpg"{after}></a>')

    unknown = [(k, u) for k, u in urls.items() if state.get(k) is None]
    if unknown:
        con.executemany("INSERT OR IGNORE INTO image_proxy(hash, url, created) VALUES(?,?,?)",
                        [(k, u, db.now()) for k, u in unknown])
        con.commit()
        check_later(unknown)
    return IMG_SRC.sub(swap, html)


_pending: "queue.Queue[tuple[str, str]]" = queue.Queue()
_worker_started = threading.Lock()
_worker_alive = False


def check_later(items):
    """처음 보는 이미지를 뒤에서 하나씩 확인한다 (크면 줄여 두고, 작으면 원래 주소로 쓰게 표시)."""
    global _worker_alive
    for item in items:
        _pending.put(item)
    with _worker_started:
        if not _worker_alive:
            _worker_alive = True
            threading.Thread(target=_drain, daemon=True).start()


def _drain():
    global _worker_alive
    from collector import details
    con = details.connect()
    cache_dir = db.DB_PATH.parent / "image_cache"
    try:
        while True:
            try:
                key, url = _pending.get(timeout=30)
            except queue.Empty:
                break
            try:
                result, size = _check(url, cache_dir / f"{key}.jpg")
            except Exception:  # 원본 서버 오류·형식 문제 → 원래 주소를 쓴다
                result, size = "failed", None
            con.execute("UPDATE image_proxy SET state = ?, bytes = ? WHERE hash = ?", (result, size, key))
            con.commit()
    finally:
        con.close()
        with _worker_started:
            _worker_alive = False


def original_url(con, key):
    _ensure(con)
    row = con.execute("SELECT url FROM image_proxy WHERE hash = ?", (key,)).fetchone()
    return row[0] if row else None


def shrink(content):
    """이미지 바이트 → 폭 MAX_WIDTH 이하 점진적 JPEG. 투명한 부분은 흰 바탕으로."""
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = 200_000_000  # 세로로 아주 긴 공고 이미지(1200×40000 등)도 연다
    image = Image.open(io.BytesIO(content))
    image.load()
    if image.mode in ("RGBA", "LA", "P"):
        image = image.convert("RGBA")
        canvas = Image.new("RGB", image.size, "white")
        canvas.paste(image, mask=image.split()[-1])
        image = canvas
    elif image.mode != "RGB":
        image = image.convert("RGB")
    if image.width > MAX_WIDTH:
        image = image.resize((MAX_WIDTH, round(image.height * MAX_WIDTH / image.width)), Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, "JPEG", quality=QUALITY, optimize=True, progressive=True)
    return out.getvalue()


def _addresses(host):
    """호스트 이름이 가리키는 IP 목록 (시험에서 바꿔 끼운다)."""
    return {item[4][0] for item in socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)}


def _is_public(address):
    ip = ipaddress.ip_address(address.split("%")[0])
    ip = getattr(ip, "ipv4_mapped", None) or ip  # ::ffff:127.0.0.1 처럼 IPv6로 감싼 IPv4
    return ip.is_global


def require_public(url):
    """서버가 대신 받아도 되는 주소인지 확인한다: HTTPS·기본 포트·계정 정보 없음·공인 IP로만 풀리는 호스트.
    아니면 ValueError. 호출한 쪽은 실패로 처리해 원래 주소를 그대로 쓴다 (사용자 브라우저가 직접 받는다)."""
    u = urlsplit(url)
    host = (u.hostname or "").rstrip(".").lower()
    if u.scheme != "https" or not host or u.username or u.password or u.port not in (None, 443):
        raise ValueError("공개 HTTPS 주소만 허용")
    try:
        addresses = {str(ipaddress.ip_address(host))}
    except ValueError:
        try:
            addresses = _addresses(host)
        except OSError as e:  # 없는 이름
            raise ValueError("주소를 찾을 수 없음") from e
    if not addresses or not all(_is_public(address) for address in addresses):
        raise ValueError("비공개 주소 차단")


@contextmanager
def _open(url):
    """리다이렉트마다 공개 주소를 검사하고 검증 IP에 연결한다. TLS는 원래 호스트로 검증한다."""
    for _ in range(MAX_REDIRECTS + 1):
        require_public(url)
        with closing(PinnedHTTPS(urlsplit(url).hostname, timeout=30, context=ssl.create_default_context())) as con:
            con.request("GET", request_target(url), headers={"User-Agent": USER_AGENT, "Accept-Encoding": "identity"})
            r = con.getresponse()
            location = r.getheader("Location") if 300 <= r.status < 400 else None
            if location:
                url = urljoin(url, location)
                continue
            if not 200 <= r.status < 300:
                raise ValueError(f"이미지 HTTP 오류 ({r.status})")
            if r.getheader("Content-Encoding", "identity").lower() not in ("", "identity"):
                raise ValueError("압축된 이미지 HTTP 응답 제외")
            yield r
            return
    raise ValueError("리다이렉트가 너무 많음")


def _read_source(response):
    chunks, size = [], 0
    while chunk := response.read(64 * 1024):
        size += len(chunk)
        if size > MAX_SOURCE_BYTES:
            raise ValueError("이미지가 너무 큼")
        chunks.append(chunk)
    return b"".join(chunks)


def cached_file(con: sqlite3.Connection, key):
    """축소본 파일 경로. 없으면 원본을 받아 만든다. 중계 대상이 아니면 None, 만들지 못하면 예외."""
    if not re.fullmatch(r"[0-9a-f]{24}", key):
        return None
    cache_dir = db.DB_PATH.parent / "image_cache"  # 수집 DB 옆 (시험에서 DB 위치를 바꾸면 함께 바뀐다)
    path = cache_dir / f"{key}.jpg"
    if path.exists():
        return path
    url = original_url(con, key)
    if not url:
        return None
    with _open(url) as r:
        content = _read_source(r)
    _save(path, content)
    return path


def _save(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(shrink(content))
    tmp.replace(path)


def _check(url, path):
    """원본을 받아 크기를 보고, 크면 축소본을 만든다. (상태, 바이트 수)"""
    with _open(url) as r:
        declared = int(r.getheader("Content-Length") or 0)
        if declared and declared < MIN_BYTES:
            return "small", declared
        content = _read_source(r)
    size = len(content)
    if size < MIN_BYTES:
        return "small", size
    _save(path, content)
    return "ready", size


def warm(con, html_rows, workers=4, budget_sec=20 * 60):
    """진행 중 공고 원문 이미지의 크기를 미리 보고 큰 것만 줄여 둔다 (첫 방문자가 기다리지 않게). 결과 요약."""
    import time
    from concurrent.futures import ThreadPoolExecutor
    _ensure(con)
    urls = {}
    for (html,) in html_rows:
        for m in IMG_SRC.finditer(html or ""):
            if not SKIP.search(m.group(2)):
                urls[_hash(m.group(2))] = m.group(2)
    known = dict(con.execute("SELECT hash, state FROM image_proxy").fetchall())
    todo = [(k, u) for k, u in urls.items() if known.get(k) not in ("small", "ready", "failed")]
    cache_dir = db.DB_PATH.parent / "image_cache"
    deadline = time.time() + budget_sec

    def one(item):
        key, url = item
        if time.time() > deadline:
            return key, url, None, None
        try:
            return (key, url, *_check(url, cache_dir / f"{key}.jpg"))
        except Exception:  # 원본 서버 오류·형식 문제 → 원래 주소를 쓴다
            return key, url, "failed", None

    counts = {"small": 0, "ready": 0, "failed": 0, "left": 0}
    with ThreadPoolExecutor(workers) as ex:
        for key, url, state, size in ex.map(one, todo):
            if state is None:
                counts["left"] += 1
                continue
            counts[state] += 1
            con.execute("INSERT INTO image_proxy(hash, url, created, bytes, state) VALUES(?,?,?,?,?) "
                        "ON CONFLICT(hash) DO UPDATE SET bytes=excluded.bytes, state=excluded.state",
                        (key, url, db.now(), size, state))
    con.commit()
    removed = _prune(cache_dir, set(urls))
    return {"images": len(urls), "checked": len(todo), **counts, "removed_old": removed}


KEEP_DAYS = 14


def _prune(cache_dir, active):
    """진행 중 공고에 더는 없는 축소본은 KEEP_DAYS가 지나면 지운다 (지난 공고를 다시 열면 그때 다시 만든다)."""
    import time
    if not cache_dir.exists():
        return 0
    cutoff = time.time() - KEEP_DAYS * 86400
    removed = 0
    for path in cache_dir.glob("*.jpg"):
        if path.stem not in active and path.stat().st_mtime < cutoff:
            path.unlink(missing_ok=True)
            removed += 1
    return removed
