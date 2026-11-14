"""실제 외부·내부 서비스 없이 공개 수집의 연결 경계를 검증한다."""

import socket
import sqlite3
from unittest.mock import Mock

import httpcore
import httpx
import pytest

from collector import db, details, net
from collector import public_network as public


@pytest.mark.parametrize("url", [
    "http://127.0.0.1/a", "http://10.0.0.1/a", "http://169.254.169.254/a", "http://0.0.0.0/a",
    "http://[::1]/a", "http://[::ffff:127.0.0.1]/a", "http://[fc00::1]/a", "http://[fe80::1]/a",
    "http://[64:ff9b::7f00:1]/a", "http://[2002:7f00:1::]/a", "http://224.0.0.1/a",
    "http://localhost/a", "http://localhost./a", "http://internal.local/a",
    "file:///etc/passwd", "ftp://example.com/a", "gopher://example.com/a",
    "http://user:pass@example.com/a", "http://example.com\\@127.0.0.1/a",
])
def test_unsafe_url_rejected_before_robots_or_request(monkeypatch, url):
    client = Mock()
    monkeypatch.setattr(net, "_client", client)
    with pytest.raises(public.UnsafeAddress):
        net.get(url)
    assert not client.mock_calls


@pytest.mark.parametrize("addresses", [["127.0.0.1"], ["10.0.0.1"], ["::1"], ["fd00::1"],
                                     ["93.184.216.34", "10.0.0.1"], ["93.184.216.34", "::1"]])
def test_private_or_mixed_dns_never_creates_socket(monkeypatch, addresses):
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [
        (socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, 80))
        for ip in addresses
    ])
    create = Mock(side_effect=AssertionError("socket must not be created"))
    monkeypatch.setattr(socket, "socket", create)
    with pytest.raises(public.UnsafeAddress):
        public.connect_public("changed.example.test", 80)
    create.assert_not_called()


def test_checked_numeric_sockaddr_is_connected_without_second_dns(monkeypatch):
    resolver = Mock(side_effect=[
        [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 443))],
        [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))],
    ])
    sock = Mock()
    monkeypatch.setattr(socket, "getaddrinfo", resolver)
    monkeypatch.setattr(socket, "socket", Mock(return_value=sock))
    stream = public.PublicBackend().connect_tcp("changed.example.test", 443, timeout=3)
    assert resolver.call_count == 1
    sock.connect.assert_called_once_with(("93.184.216.34", 443))
    tls = Mock()
    stream.start_tls(tls, server_hostname="changed.example.test", timeout=3)
    tls.wrap_socket.assert_called_once_with(sock, server_hostname="changed.example.test")


def test_transport_preserves_host_path_key_body_and_tls_hostname(monkeypatch):
    class Stream(httpcore.NetworkStream):
        def __init__(self):
            self.written = bytearray()
            self.names = []
        def read(self, count, timeout=None):
            return b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok"
        def write(self, data, timeout=None):
            self.written.extend(data)
        def start_tls(self, ssl_context, server_hostname=None, timeout=None):
            self.names.append(server_hostname)
            return self
        def close(self):
            pass
    stream = Stream()
    connect = Mock(return_value=stream)
    monkeypatch.setattr(public.PublicBackend, "connect_tcp", connect)
    with httpx.Client(transport=public.PublicTransport(), trust_env=False) as client:
        response = client.post("https://api.example.test:8443/resource", params={"serviceKey": "synthetic"},
                               data={"field": "value"})
    assert response.text == "ok"
    assert stream.names == ["api.example.test"]
    assert b"POST /resource?serviceKey=synthetic HTTP/1.1" in stream.written
    assert b"Host: api.example.test:8443" in stream.written
    assert stream.written.endswith(b"field=value")


@pytest.fixture
def mock_client(monkeypatch):
    clients = []
    monkeypatch.setattr(net, "_robots", {})
    monkeypatch.setattr(net, "throttle", Mock())
    def install(handler, **options):
        client = httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False, **options)
        clients.append(client)
        monkeypatch.setattr(net, "_client", client)
        return client
    yield install
    for client in clients:
        client.close()


@pytest.mark.parametrize("status,method,body", [(301, "GET", b""), (302, "GET", b""), (303, "GET", b""),
                                             (307, "POST", b"x=one"), (308, "POST", b"x=one")])
def test_redirect_preserves_httpx_method_body_cookie_contract(mock_client, status, method, body):
    seen = []
    def handler(request):
        seen.append(request)
        if request.url.path == "/robots.txt":
            return httpx.Response(404, headers={"set-cookie": "robot=yes; Path=/"})
        if request.url.path == "/start":
            return httpx.Response(status, headers={"location": "/end", "set-cookie": "session=ok; Path=/"})
        return httpx.Response(200)
    mock_client(handler)
    response = net.post("https://jobs.example.test/start", {"x": "one"})
    assert [previous.status_code for previous in response.history] == [status]
    assert seen[-1].method == method and seen[-1].content == body
    assert "robot=yes" in seen[-2].headers["cookie"]
    assert "session=ok" in seen[-1].headers["cookie"]
    assert net.throttle.call_count == 3


def test_cross_origin_redirect_drops_authorization_and_scopes_cookies(mock_client):
    seen = []
    def handler(request):
        seen.append(request)
        if request.url.host == "one.example.test":
            return httpx.Response(302, headers={"location": "https://two.example.test/end",
                                               "set-cookie": "private=synthetic; Path=/"})
        return httpx.Response(200)
    mock_client(handler, headers={"Authorization": "Bearer synthetic"})
    net.get("https://one.example.test/start", check_robots=False)
    assert seen[0].headers["authorization"] == "Bearer synthetic"
    assert "authorization" not in seen[1].headers and "cookie" not in seen[1].headers
    assert seen[1].headers["host"] == "two.example.test"


@pytest.mark.parametrize("kind", ["content", "robots", "post"])
def test_redirect_to_private_is_rejected_before_target_request(mock_client, kind):
    seen = []
    def handler(request):
        seen.append(str(request.url))
        if request.url.path == "/robots.txt" and kind != "robots":
            return httpx.Response(404)
        return httpx.Response(303, headers={"location": "http://127.0.0.1/private-proof"})
    mock_client(handler)
    with pytest.raises((public.UnsafeAddress, net.Disallowed)):
        (net.post if kind == "post" else net.get)("https://jobs.example.test/start")
    assert all("127.0.0.1" not in url for url in seen)


def test_redirect_destination_robots_checked_before_content_and_key_not_in_robots(mock_client):
    seen = []
    def handler(request):
        seen.append(request)
        if request.url.path == "/robots.txt":
            assert not request.url.query
            return httpx.Response(200, text="User-agent: *\nDisallow: /blocked")
        return httpx.Response(302, headers={"location": "/blocked"})
    mock_client(handler)
    with pytest.raises(net.Disallowed):
        net.get("https://jobs.example.test/start", params={"serviceKey": "synthetic"})
    assert len(seen) == 2 and seen[1].url.params["serviceKey"] == "synthetic"
    assert list(net._robots) == ["https://jobs.example.test"]


def test_work24_private_iframe_cannot_be_saved(mock_client):
    seen = []
    def handler(request):
        seen.append(str(request.url))
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, text='<div id="contents"><iframe src="http://127.0.0.1/private"></iframe></div>')
    mock_client(handler)
    con = sqlite3.connect(":memory:")
    con.executescript(db.SCHEMA + details.SCHEMA)
    con.execute("ALTER TABLE posting_details ADD COLUMN version INTEGER NOT NULL DEFAULT 1")
    db.upsert(con, "work24", "synthetic", "Synthetic Job", "Synthetic Org", "https://jobs.example.test/detail")
    pid = con.execute("SELECT id FROM postings").fetchone()[0]
    details.fetch_one(con, pid)
    status, html = con.execute("SELECT status,html FROM posting_details").fetchone()
    assert status == "empty" and "127.0.0.1" not in html
    assert all("127.0.0.1" not in url for url in seen)
    con.close()


def test_failed_robots_only_retries_guarded_transport(mock_client, monkeypatch):
    import subprocess
    import urllib.request
    fallback = Mock(side_effect=AssertionError("unsafe fallback"))
    monkeypatch.setattr(subprocess, "run", fallback)
    monkeypatch.setattr(urllib.request, "urlopen", fallback)
    monkeypatch.setattr(net.time, "sleep", lambda _: None)
    calls = []
    def handler(request):
        calls.append(request)
        raise httpx.ConnectError("synthetic")
    mock_client(handler)
    assert net.allowed("https://jobs.example.test/detail") is False
    assert len(calls) == 4 and not fallback.mock_calls
