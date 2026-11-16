"""원문 이미지 중계·축소 시험."""
import io
from typing import ClassVar

import pytest
from PIL import Image

from app import images
from collector import db, details


def _png(width, height):
    out = io.BytesIO()
    Image.new("RGBA", (width, height), (255, 0, 0, 128)).save(out, "PNG")
    return out.getvalue()


def test_rewrite_only_registers_images_in_original(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    queued = []
    monkeypatch.setattr(images, "check_later", queued.extend)
    con = details.connect()
    html = '<p>공고</p><img src="https://a.com/big.png" alt=""><img src="https://a.com/move.gif">'
    key = images._hash("https://a.com/big.png")
    # 처음 보는 이미지는 원래 주소 그대로 보이고(첫 방문자가 기다리지 않게), 뒤에서 확인하도록 줄을 세운다
    first = images.rewrite(con, html, "http://api/")
    assert first == html and queued == [(key, "https://a.com/big.png")]
    # 확인 결과 큰 이미지면 다음부터 축소본 주소
    con.execute("UPDATE image_proxy SET state = 'ready' WHERE hash = ?", (key,))
    out = images.rewrite(con, html, "http://api/")
    assert f'<a href="https://a.com/big.png" target="_blank" rel="noreferrer noopener"><img src="http://api/api/v1/images/{key}.jpg"' in out.replace(' alt=""', "")
    assert 'src="https://a.com/move.gif"' in out  # 움직이는 GIF는 그대로
    assert images.original_url(con, key) == "https://a.com/big.png"
    assert images.cached_file(con, "0" * 24) is None  # 등록하지 않은 주소는 중계하지 않는다
    assert images.cached_file(con, "../../etc") is None


def test_shrink_to_max_width_jpeg():
    small = images.shrink(_png(3000, 6000))
    image = Image.open(io.BytesIO(small))
    assert image.format == "JPEG" and image.width == images.MAX_WIDTH and image.height == 2160


def test_endpoint_shrinks_once_and_caches(tmp_path, monkeypatch):
    monkeypatch.setattr(images, "check_later", lambda items: None)
    from fastapi.testclient import TestClient

    from app import main
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(main, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    images.rewrite(con, '<img src="https://a.com/big.png">', "http://api/")
    con.close()
    _Response.routes = {"https://a.com/big.png": (200, {}, _png(2000, 1000))}
    _Response.requested = []
    monkeypatch.setattr(images, "PinnedHTTPS", _Connection)
    monkeypatch.setattr(images, "_addresses", lambda host: {"93.184.216.34"})
    client = TestClient(main.app)
    key = images._hash("https://a.com/big.png")
    first = client.get(f"/api/v1/images/{key}.jpg")
    second = client.get(f"/api/v1/images/{key}.jpg")
    assert first.status_code == 200 and first.headers["content-type"] == "image/jpeg"
    assert second.content == first.content and len(_Response.requested) == 1
    assert client.get(f"/api/v1/images/{'1' * 24}.jpg").status_code == 404


def test_warm_marks_small_images_direct_and_shrinks_big(tmp_path, monkeypatch):
    """미리 보기: 작은 이미지는 원래 주소 그대로, 큰 이미지만 축소본 주소로."""
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()

    def fake_check(url, path):
        if "small" in url:
            return "small", 10_000
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(images.shrink(_png(1500, 800)))
        return "ready", 5_000_000
    monkeypatch.setattr(images, "_check", fake_check)
    html = '<img src="https://a.com/small.png"><img src="https://a.com/big.png">'
    assert images.warm(con, [(html,)])["ready"] == 1
    out = images.rewrite(con, html, "http://api/")
    assert 'src="https://a.com/small.png"' in out
    assert f'api/v1/images/{images._hash("https://a.com/big.png")}.jpg' in out
    assert images.cached_file(con, images._hash("https://a.com/big.png")).exists()


def test_old_unused_cache_files_are_pruned(tmp_path):
    import os
    import time
    cache = tmp_path / "image_cache"
    cache.mkdir()
    old, used, fresh = cache / "aaa.jpg", cache / "bbb.jpg", cache / "ccc.jpg"
    for f in (old, used, fresh):
        f.write_bytes(b"x")
    past = time.time() - 30 * 86400
    os.utime(old, (past, past))
    os.utime(used, (past, past))
    assert images._prune(cache, {"bbb"}) == 1
    assert not old.exists() and used.exists() and fresh.exists()


class _Response:
    """고정 IP 연결 대신 끼우는 가짜 응답. 주소별 상태·헤더·본문과 요청 순서를 확인한다."""
    routes: ClassVar[dict] = {}
    requested: ClassVar[list] = []

    def __init__(self, url):
        type(self).requested.append(url)
        self.status, self.headers, body = type(self).routes[url]
        self.body = io.BytesIO(body)

    def getheader(self, name, default=None):
        return self.headers.get(name.lower(), default)

    def read(self, size=-1):
        return self.body.read(size)


class _Connection:
    def __init__(self, host, **_kwargs):
        self.host = host

    def request(self, method, target, *, headers):
        assert method == "GET" and headers["Accept-Encoding"] == "identity"
        self.url = f"https://{self.host}{target}"

    def getresponse(self):
        return _Response(self.url)

    def close(self):
        pass


@pytest.fixture
def fake_net(monkeypatch):
    """public.example은 공인 IP, 나머지 이름은 정해 둔 IP로 풀리는 가짜 DNS와 가짜 응답."""
    dns = {"public.example": {"93.184.216.34"}, "cdn.example": {"93.184.216.35"}}
    monkeypatch.setattr(images, "_addresses", lambda host: dns[host])
    _Response.routes, _Response.requested = {}, []
    monkeypatch.setattr(images, "PinnedHTTPS", _Connection)
    return dns, _Response


@pytest.mark.parametrize("url", [
    "http://public.example/a.png",            # HTTPS 아님
    "https://public.example:8443/a.png",      # 기본 포트 아님
    "https://user:pw@public.example/a.png",   # 계정 정보 포함
    "https://127.0.0.1/a.png",                # 자기 자신
    "https://10.0.0.5/a.png",                 # 사설망
    "https://192.168.0.10/a.png",
    "https://169.254.169.254/latest/meta-data/",  # 클라우드 내부 주소
    "https://[::1]/a.png",
    "https://[::ffff:127.0.0.1]/a.png",       # IPv6로 감싼 내부 IPv4
    "https://internal.example/a.png",         # 이름은 공개처럼 보이지만 사설 IP로 풀림
    "https://mixed.example/a.png",            # 공인·사설 IP가 섞여 풀림
    "https://nowhere.example/a.png",          # 풀리는 IP 없음
    "https:///a.png",                         # 호스트 없음
])
def test_require_public_rejects_non_public_addresses(fake_net, url):
    dns, _ = fake_net
    dns.update({"internal.example": {"10.1.2.3"}, "mixed.example": {"93.184.216.34", "192.168.1.1"},
                "nowhere.example": set()})
    with pytest.raises(ValueError):
        images.require_public(url)


def test_require_public_accepts_public_https(fake_net):
    images.require_public("https://public.example/a.png")
    images.require_public("https://PUBLIC.example:443/a.png?x=1")
    images.require_public("https://93.184.216.34/a.png")


def test_registered_internal_address_is_never_requested(tmp_path, monkeypatch, fake_net):
    """공고 원문에 내부 주소가 이미지로 들어 있어도 서버는 그 주소로 요청하지 않는다."""
    _, response = fake_net
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(images, "check_later", lambda items: None)
    con = details.connect()
    url = "https://169.254.169.254/latest/meta-data/iam.png"
    images.rewrite(con, f'<img src="{url}">', "http://api/")
    with pytest.raises(ValueError):
        images.cached_file(con, images._hash(url))
    with pytest.raises(ValueError):
        images._check(url, tmp_path / "x.jpg")
    assert response.requested == []
    # 미리 보기(warm)는 실패로 표시해 원래 주소를 그대로 쓰게 한다
    assert images.warm(con, [(f'<img src="{url}">',)])["failed"] == 1
    assert response.requested == []


def test_redirect_to_public_address_is_followed(tmp_path, fake_net):
    _, response = fake_net
    big = _png(1500, 800) + b"0" * images.MIN_BYTES
    response.routes = {
        "https://public.example/a.png": (302, {"location": "https://cdn.example/real.png"}, b""),
        "https://cdn.example/real.png": (200, {}, big),
    }
    state, size = images._check("https://public.example/a.png", tmp_path / "a.jpg")
    assert state == "ready" and size == len(big) and (tmp_path / "a.jpg").exists()
    assert response.requested == ["https://public.example/a.png", "https://cdn.example/real.png"]


def test_relative_redirect_stays_on_the_checked_host(tmp_path, fake_net):
    _, response = fake_net
    response.routes = {
        "https://public.example/a.png": (301, {"location": "/moved/a.png"}, b""),
        "https://public.example/moved/a.png": (200, {"content-length": "1000"}, b"x" * 1000),
    }
    assert images._check("https://public.example/a.png", tmp_path / "a.jpg") == ("small", 1000)


@pytest.mark.parametrize("target", [
    "https://127.0.0.1/admin",
    "http://public.example/a.png",
    "https://internal.example/a.png",
    "//169.254.169.254/latest/meta-data/",
])
def test_redirect_to_non_public_address_is_blocked(tmp_path, fake_net, target):
    """공개 주소가 내부 주소로 넘겨 보내도 따라가지 않는다."""
    dns, response = fake_net
    dns["internal.example"] = {"10.1.2.3"}
    response.routes = {"https://public.example/a.png": (302, {"location": target}, b"")}
    with pytest.raises(ValueError):
        images._check("https://public.example/a.png", tmp_path / "a.jpg")
    assert response.requested == ["https://public.example/a.png"]


def test_redirect_chain_is_limited(tmp_path, fake_net):
    _, response = fake_net
    response.routes = {"https://public.example/a.png": (302, {"location": "https://public.example/a.png"}, b"")}
    with pytest.raises(ValueError):
        images._check("https://public.example/a.png", tmp_path / "a.jpg")
    assert len(response.requested) == images.MAX_REDIRECTS + 1


def test_image_response_limit_is_enforced_while_reading(tmp_path, monkeypatch, fake_net):
    _, response = fake_net
    monkeypatch.setattr(images, "MAX_SOURCE_BYTES", 3)
    response.routes = {"https://public.example/a.png": (200, {}, b"1234")}
    with pytest.raises(ValueError, match="너무 큼"):
        images._check("https://public.example/a.png", tmp_path / "a.jpg")
    assert not (tmp_path / "a.jpg").exists()


def test_unrequested_http_compression_is_rejected(tmp_path, fake_net):
    _, response = fake_net
    response.routes = {"https://public.example/a.png": (200, {"content-encoding": "gzip"}, b"untrusted")}
    with pytest.raises(ValueError, match="압축"):
        images._check("https://public.example/a.png", tmp_path / "a.jpg")
    assert not (tmp_path / "a.jpg").exists()
