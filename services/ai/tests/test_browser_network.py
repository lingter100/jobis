"""새로 만든 합성 서버 외 실제 목적지에 연결하지 않는 브라우저 경계 회귀."""

import asyncio
import socket
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest
from playwright.sync_api import Error, sync_playwright

from collector import browser_network as browsers
from collector import details, net
from collector import public_network as public


@pytest.fixture
def synthetic_origin(monkeypatch):
    paths, destinations = [], []
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        def log_message(self, *args):
            pass
        def do_GET(self):
            paths.append(self.path)
            if self.path == "/robots.txt":
                self.send_response(404)
                body = b""
            elif self.path == "/redirect":
                self.send_response(302)
                self.send_header("Location", f"http://127.0.0.1:{self.server.server_port}/private")
                body = b""
            else:
                self.send_response(200)
                private = f"http://127.0.0.1:{self.server.server_port}/private"
                embedded = (f'<iframe src="{private}"></iframe><img src="{private}">'
                            f'<script>fetch("{private}").catch(()=>{{}});'
                            f'new WebSocket("{private.replace("http:", "ws:")}");</script>')
                body = ('<html><body><main>' + 'Synthetic public posting body. ' * 30 + '</main>'
                        + (embedded if self.path == "/embedded" else "") + '</body></html>').encode()
            self.send_header("Content-Type", "text/html")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(body)
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    original_resolve, original_connect = socket.getaddrinfo, socket.socket.connect
    def resolve(host, port, *args, **kwargs):
        if host == "fixture.example.test":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", port))]
        if host == "private.example.test":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", port))]
        # 숫자 사설 주소는 실제 DNS 없이 표준 파서가 돌려준다. guard가 연결 전에 거부해야 한다.
        if host in {"127.0.0.1", "localhost", "::1", "169.254.169.254"}:
            return original_resolve(host, port, *args, **kwargs)
        raise OSError("실제 DNS 금지")
    def connect(sock, address):
        if address[0] == "93.184.216.34" and address[1] == server.server_port:
            destinations.append(address)
            return original_connect(sock, ("127.0.0.1", server.server_port))
        # 테스트 서버·Playwright의 프로세스 IPC만 loopback으로 연결한다.
        if address[0] in {"127.0.0.1", "::1"}:
            return original_connect(sock, address)
        raise AssertionError("실제 목적지 연결 금지")
    monkeypatch.setattr(socket, "getaddrinfo", resolve)
    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(net, "_robots", {})
    monkeypatch.setattr(net, "throttle", lambda url: None)
    try:
        yield f"http://fixture.example.test:{server.server_port}", server.server_port, paths, destinations
    finally:
        net._client._transport.pool.close()
        server.shutdown()
        server.server_close()


def test_browser_proxy_blocks_private_navigation_redirect_and_subresources(synthetic_origin, tmp_path):
    url, port, paths, destinations = synthetic_origin
    local = tmp_path / "synthetic-private.txt"
    local.write_text("SYNTHETIC FILE MUST NOT BE READ", encoding="utf-8")
    with sync_playwright() as playwright:
        browser = browsers.launch(playwright.chromium)
        try:
            page = browser.new_page()
            page.goto(url + "/embedded", wait_until="networkidle")
            assert "Synthetic public" in page.locator("main").inner_text()
            for target in [f"http://127.0.0.1:{port}/private", f"http://localhost:{port}/private",
                           f"http://private.example.test:{port}/private", f"http://[::1]:{port}/private",
                           url + "/redirect", local.as_uri(), "ftp://fixture.example.test/private"]:
                with pytest.raises(Error):
                    page.goto(target, timeout=5000)
            assert "/private" not in paths
            assert destinations and all(ip == "93.184.216.34" for ip, _ in destinations)
        finally:
            browser.close()


def test_browser_has_no_direct_fallback_after_proxy_closes(synthetic_origin, monkeypatch):
    url, port, paths, _ = synthetic_origin
    created = []
    original = browsers.PublicProxy
    def factory():
        proxy = original()
        created.append(proxy)
        return proxy
    monkeypatch.setattr(browsers, "PublicProxy", factory)
    with sync_playwright() as playwright:
        browser = browsers.launch(playwright.chromium)
        try:
            page = browser.new_page()
            page.goto(url + "/clean")
            created[0].close()
            for target in [url + "/after-close", f"http://127.0.0.1:{port}/private"]:
                with pytest.raises(Error):
                    page.goto(target, timeout=5000)
            assert "/after-close" not in paths and "/private" not in paths
        finally:
            browser.close()


def test_private_item_does_not_cancel_browser_batch(synthetic_origin):
    url, port, paths, _ = synthetic_origin
    results = []
    asyncio.run(details._browser_fill(
        [(1, f"http://127.0.0.1:{port}/private", True, False), (2, url + "/clean", True, False)],
        1, lambda *result: results.append(result),
    ))
    assert [(result[0], result[1]) for result in results] == [(1, "blocked"), (2, "ok")]
    assert "/private" not in paths


def test_proxy_limits_connections_and_closes_waiting_tunnels(monkeypatch):
    monkeypatch.setattr(browsers, "MAX_CONNECTIONS", 2)
    proxy = browsers.PublicProxy()
    connections = []
    try:
        for _ in range(2):
            connection = socket.create_connection(proxy.server.server_address, timeout=2)
            connection.sendall(b"\x05\x01\x00")
            assert connection.recv(2) == b"\x05\x00"
            connections.append(connection)
        with socket.create_connection(proxy.server.server_address, timeout=2) as rejected:
            assert rejected.recv(1) == b""
        proxy.close()
        assert not proxy.thread.is_alive()
        for connection in connections:
            assert connection.recv(1) == b""
    finally:
        proxy.close()
        for connection in connections:
            connection.close()


def test_proxy_rejects_private_before_upstream_socket(monkeypatch):
    attempts = []
    original = public.connect_public
    def connect(host, port, **kwargs):
        attempts.append((host, port))
        return original(host, port, **kwargs)
    monkeypatch.setattr(browsers, "connect_public", connect)
    proxy = browsers.PublicProxy()
    try:
        with socket.create_connection(proxy.server.server_address, timeout=2) as client:
            client.sendall(b"\x05\x01\x00")
            assert client.recv(2) == b"\x05\x00"
            client.sendall(b"\x05\x01\x00\x01\x7f\x00\x00\x01\x00\x50")
            assert client.recv(10)[1] == 2
            assert attempts == [("127.0.0.1", 80)]
    finally:
        proxy.close()


def test_every_collector_browser_launch_uses_guard():
    root = Path(browsers.__file__).parent
    remaining = []
    for path in root.rglob("*.py"):
        if path.name != "browser_network.py" and "chromium.launch(" in path.read_text(encoding="utf-8"):
            remaining.append(path.relative_to(root))
    assert remaining == []
