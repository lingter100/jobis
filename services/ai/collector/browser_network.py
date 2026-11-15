"""수집 Chromium의 모든 TCP 연결을 공개 주소 검증 프록시로 제한한다."""

import ipaddress
import select
import socket
import socketserver
import threading
import time
from urllib.parse import urlsplit

from .public_network import UnsafeAddress, connect_public

MAX_CONNECTIONS = 64
IDLE_TIMEOUT = 60
MAX_TUNNEL_SECONDS = 180
GUARD_ARGS = [
    "--proxy-bypass-list=<-loopback>",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--disable-quic",
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
]


def _read(sock, count):
    data = bytearray()
    while len(data) < count:
        part = sock.recv(count - len(data))
        if not part:
            raise OSError("프록시 연결 종료")
        data.extend(part)
    return bytes(data)


class _Handler(socketserver.BaseRequestHandler):
    def handle(self):
        downstream = self.request
        upstream = None
        downstream.settimeout(10)
        with self.server.lock:
            if self.server.stopping:
                downstream.close()
                return
            self.server.sockets.add(downstream)
        try:
            version, count = _read(downstream, 2)
            if version != 5 or count == 0 or 0 not in _read(downstream, count):
                downstream.sendall(b"\x05\xff")
                return
            downstream.sendall(b"\x05\x00")
            version, command, reserved, kind = _read(downstream, 4)
            if version != 5 or command != 1 or reserved != 0:
                raise UnsafeAddress("TCP CONNECT만 허용")
            if kind == 1:
                host = str(ipaddress.ip_address(_read(downstream, 4)))
            elif kind == 4:
                host = str(ipaddress.ip_address(_read(downstream, 16)))
            elif kind == 3:
                size = _read(downstream, 1)[0]
                if size == 0:
                    raise UnsafeAddress("호스트 필요")
                host = _read(downstream, size).decode("ascii")
            else:
                raise UnsafeAddress("TCP 주소 형식 오류")
            port = int.from_bytes(_read(downstream, 2), "big")
            upstream = connect_public(host, port, timeout=10)
            with self.server.lock:
                if self.server.stopping:
                    return
                self.server.sockets.add(upstream)
            downstream.sendall(b"\x05\x00\x00\x01\x00\x00\x00\x00\x00\x00")
            downstream.settimeout(10)
            upstream.settimeout(10)
            started = active = time.monotonic()
            while not self.server.stopping:
                now = time.monotonic()
                if now - active > IDLE_TIMEOUT or now - started > MAX_TUNNEL_SECONDS:
                    break
                ready, _, _ = select.select([downstream, upstream], [], [], 0.5)
                for source in ready:
                    data = source.recv(65536)
                    if not data:
                        return
                    (upstream if source is downstream else downstream).sendall(data)
                    active = time.monotonic()
        except (OSError, ValueError, UnicodeError):
            # URL·인증값은 출력하지 않는다. 거부 시 직접 연결로 전환하지 않는다.
            try:
                downstream.sendall(b"\x05\x02\x00\x01\x00\x00\x00\x00\x00\x00")
            except OSError:
                pass
        finally:
            for sock in (downstream, upstream):
                if sock is not None:
                    with self.server.lock:
                        self.server.sockets.discard(sock)
                    sock.close()


class _Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    block_on_close = False
    allow_reuse_address = False

    def __init__(self):
        self.lock = threading.Lock()
        self.sockets = set()
        self.stopping = False
        self.slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(("127.0.0.1", 0), _Handler)

    def process_request(self, request, client_address):
        with self.lock:
            if self.stopping:
                request.close()
                return
        if not self.slots.acquire(blocking=False):
            request.close()
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # 예외에 포함될 수 있는 요청 원문을 기본 traceback으로 출력하지 않는다.
        pass


class PublicProxy:
    def __init__(self):
        self.server = _Server()
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.05},
                                       daemon=True, name="collector-public-proxy")
        self.thread.start()
        self.address = f"socks5://127.0.0.1:{self.server.server_address[1]}"
        self.close_lock = threading.Lock()

    def close(self):
        with self.close_lock:
            if self.server.stopping:
                return
            with self.server.lock:
                self.server.stopping = True
            self.server.shutdown()
            with self.server.lock:
                sockets = list(self.server.sockets)
            for sock in sockets:
                try:
                    sock.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                sock.close()
            self.server.server_close()
            self.thread.join(timeout=1)


def _options(proxy, options):
    if "proxy" in options or "args" in options or "ignore_default_args" in options:
        raise ValueError("수집 브라우저의 네트워크 설정 재정의 금지")
    return {**options, "proxy": {"server": proxy.address}, "args": list(GUARD_ARGS)}


def _context_options(options):
    if "proxy" in options or options.get("ignore_https_errors"):
        raise ValueError("수집 브라우저의 프록시·TLS 검증 재정의 금지")
    return {**options, "service_workers": "block"}


def _allowed_scheme(url):
    # data/blob/about는 네트워크 연결이 없는 페이지 내부 자료다.
    return urlsplit(url).scheme in {"http", "https", "data", "blob", "about"}


def launch(chromium, **options):
    proxy = PublicProxy()
    try:
        browser = chromium.launch(**_options(proxy, options))
    except Exception:
        proxy.close()
        raise
    new_context, new_page, close = browser.new_context, browser.new_page, browser.close

    def guard(context):
        def route_request(route):
            if _allowed_scheme(route.request.url):
                route.continue_()
            else:
                route.abort()
        context.route("**/*", route_request)
        return context

    def context(**kwargs):
        return guard(new_context(**_context_options(kwargs)))

    def page(**kwargs):
        result = new_page(**_context_options(kwargs))
        guard(result.context)
        return result

    def closing(*args, **kwargs):
        try:
            return close(*args, **kwargs)
        finally:
            proxy.close()

    browser.new_context, browser.new_page, browser.close = context, page, closing
    browser.on("disconnected", lambda *_: proxy.close())
    return browser


async def launch_async(chromium, **options):
    proxy = PublicProxy()
    try:
        browser = await chromium.launch(**_options(proxy, options))
    except BaseException:
        proxy.close()
        raise
    new_context, new_page, close = browser.new_context, browser.new_page, browser.close

    async def guard(context):
        async def route_request(route):
            if _allowed_scheme(route.request.url):
                await route.continue_()
            else:
                await route.abort()
        await context.route("**/*", route_request)
        return context

    async def context(**kwargs):
        return await guard(await new_context(**_context_options(kwargs)))

    async def page(**kwargs):
        result = await new_page(**_context_options(kwargs))
        await guard(result.context)
        return result

    async def closing(*args, **kwargs):
        try:
            return await close(*args, **kwargs)
        finally:
            proxy.close()

    browser.new_context, browser.new_page, browser.close = context, page, closing
    browser.on("disconnected", lambda *_: proxy.close())
    return browser
