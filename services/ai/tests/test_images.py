"""원문 이미지 중계·축소 시험."""
import io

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
    calls = []

    class FakeStream:
        def __init__(self, *a, **k):
            calls.append(a)

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def raise_for_status(self):
            pass

        def iter_bytes(self):
            yield _png(2000, 1000)

    monkeypatch.setattr(images.httpx, "stream", FakeStream)
    client = TestClient(main.app)
    key = images._hash("https://a.com/big.png")
    first = client.get(f"/api/v1/images/{key}.jpg")
    second = client.get(f"/api/v1/images/{key}.jpg")
    assert first.status_code == 200 and first.headers["content-type"] == "image/jpeg"
    assert second.content == first.content and len(calls) == 1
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
