"""외부 원문·진단 오류가 서버의 비밀과 자원을 노출하지 않는지 확인한다."""

import io
import socket
import sqlite3
import ssl
from datetime import date, timedelta

import httpx
import pytest

from app import images, main
from collector import alert, daily, db, run


def test_collection_failure_does_not_store_or_log_provider_key(capsys, monkeypatch):
    marker = "synthetic-security-audit-marker"
    con = sqlite3.connect(":memory:")
    con.executescript(db.SCHEMA)

    def fail(_con):
        httpx.Response(403, request=httpx.Request(
            "GET", "https://provider.example/list", params={"serviceKey": marker},
        )).raise_for_status()

    monkeypatch.setitem(run.SOURCES, "audit", fail)
    result = run.collect(con, ["audit"])
    note = con.execute("SELECT note FROM runs").fetchone()[0]
    captured = capsys.readouterr()
    con.close()
    assert marker not in str(result)
    assert marker not in note
    assert marker not in captured.out + captured.err
    assert "HTTPStatusError" in note and "403" in note


def test_public_sources_does_not_expose_existing_diagnostic_notes(monkeypatch):
    con = sqlite3.connect(":memory:")
    con.executescript(db.SCHEMA)
    db.log_run(con, "audit", db.now(), 0, 0, 1, note="legacy-token-and-private-path")
    monkeypatch.setattr(main, "_connect", lambda: con)
    response = main.sources()
    assert response["items"][0]["note"] is None
    assert "legacy-token" not in str(response)


def test_daily_publish_failure_does_not_record_private_connection_details(monkeypatch, capsys):
    def fail():
        raise RuntimeError("synthetic-private-connection-marker")

    monkeypatch.setattr(daily.shared_db, "connect_remote", fail)
    result = daily._publish(None)
    captured = capsys.readouterr()
    assert result == {"error": "RuntimeError"}
    assert "synthetic-private" not in captured.out + captured.err


def test_webhook_failure_does_not_log_credential_url(monkeypatch, capsys):
    url = "https://provider.example/synthetic-webhook-credential"
    monkeypatch.setattr(alert, "load_env", lambda: {"COLLECTOR_ALERT_WEBHOOK": url})
    monkeypatch.setattr(alert.httpx, "post", lambda *args, **kwargs: httpx.Response(
        403, request=httpx.Request("POST", url),
    ))
    assert alert.send("시험", ["합성 입력"]) is False
    captured = capsys.readouterr()
    assert "synthetic-webhook-credential" not in captured.out + captured.err


def test_period_cache_has_a_fixed_bound(monkeypatch):
    monkeypatch.setattr(main, "_list_cache", {})
    monkeypatch.setattr(main, "_refreshed_at", {})
    monkeypatch.setattr(main, "_refreshing", set())
    for offset in range(1000):
        since = date(2020, 1, 1) + timedelta(days=offset)
        main._refreshed_at[(since, None)] = float(offset)
        main._store(("same-db", since, None), {"json": b"synthetic"})
    assert len(main._list_cache) <= 8
    assert len(main._refreshed_at) <= 8


def test_period_cache_keeps_recently_used_period(monkeypatch):
    monkeypatch.setattr(main, "_list_cache", {})
    monkeypatch.setattr(main, "_refreshed_at", {})
    monkeypatch.setattr(main, "_refreshing", set())
    monkeypatch.setattr(main, "_signature", lambda con: "same-db")
    since = date(2020, 1, 1)
    for offset in range(8):
        main._store(("same-db", since + timedelta(days=offset), None), {"value": offset})
    assert main._cache_entry(None, since)["value"] == 0
    main._store(("same-db", since + timedelta(days=8), None), {"value": 8})
    assert ("same-db", since, None) in main._list_cache
    assert ("same-db", since + timedelta(days=1), None) not in main._list_cache


def test_period_refresh_has_a_fixed_inflight_bound(monkeypatch):
    monkeypatch.setattr(main, "_refreshing", {(offset, None) for offset in range(8)})
    monkeypatch.setattr(main, "_refreshed_at", {})
    main._refresh_later(date(2020, 1, 1), None)
    assert len(main._refreshing) == 8
    assert main._refreshed_at == {}


@pytest.mark.parametrize("rebound", [False, True])
def test_image_connection_pins_validated_ip_and_keeps_tls_hostname(monkeypatch, rebound):
    calls, connects, server_names = [], [], []

    def addresses(host, port, **_kwargs):
        calls.append(host)
        ip = "127.0.0.1" if rebound and len(calls) > 1 else "93.184.216.34"
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port))]

    class Socket:
        def sendall(self, _data):
            pass

        def makefile(self, *_args):
            return io.BytesIO(b"HTTP/1.1 200 OK\r\nContent-Length: 3\r\n\r\nabc")

        def close(self):
            pass

    class Context:
        def wrap_socket(self, raw, *, server_hostname):
            server_names.append(server_hostname)
            return raw

    def connect(address, _timeout):
        connects.append(address)
        return Socket()

    def unpinned(*_args, **_kwargs):
        pytest.fail("검증 후 호스트 이름으로 HTTP 연결을 다시 요청함")

    monkeypatch.setattr(socket, "getaddrinfo", addresses)
    monkeypatch.setattr(socket, "create_connection", connect)
    monkeypatch.setattr(ssl, "create_default_context", Context)
    monkeypatch.setattr(httpx, "stream", unpinned)
    if rebound:
        with pytest.raises(ValueError, match="비공개"), images._open("https://public.example/image.png"):
            pass
        assert connects == []
    else:
        with images._open("https://public.example/image.png") as response:
            assert response.read() == b"abc"
        assert connects == [("93.184.216.34", 443)]
        assert server_names == ["public.example"]
