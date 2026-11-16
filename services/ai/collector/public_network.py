"""공개 수집의 TCP 경계. DNS 결과를 검증한 주소에 직접 연결한다."""

import ipaddress
import select
import socket
import ssl
from contextlib import contextmanager

import httpcore
import httpx


class UnsafeAddress(ValueError):
    """공개 인터넷 수집 대상이 아닌 주소."""


def _public(address):
    ip = ipaddress.ip_address(address)
    if not ip.is_global or ip.is_multicast or ip.is_reserved or getattr(ip, "is_site_local", False):
        return False
    if ip.version == 6:
        if ip.ipv4_mapped is not None:
            return _public(str(ip.ipv4_mapped))
        # 변환·터널 주소가 사설 IPv4로 이어지는 우회를 허용하지 않는다.
        if any(ip in ipaddress.ip_network(prefix) for prefix in
               ("64:ff9b::/96", "64:ff9b:1::/48", "2002::/16", "2001::/32")):
            return False
    return True


def validate_url(url):
    if any(ord(char) <= 32 for char in str(url)) or "\\" in str(url):
        raise UnsafeAddress("공개 HTTP 주소만 허용")
    try:
        parsed = httpx.URL(url)
        if parsed.scheme not in {"http", "https"} or not parsed.host or parsed.userinfo:
            raise UnsafeAddress("공개 HTTP 주소만 허용")
        host = parsed.host
        if "%" in host or host.rstrip(".").lower().endswith((".localhost", ".local", ".internal")):
            raise UnsafeAddress("비공개 주소 차단")
        if host.rstrip(".").lower() == "localhost":
            raise UnsafeAddress("비공개 주소 차단")
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            pass
        else:
            if not _public(str(address)):
                raise UnsafeAddress("비공개 주소 차단")
    except httpx.InvalidURL as exc:
        raise UnsafeAddress("공개 HTTP 주소만 허용") from exc
    return parsed


def resolve_public(host, port):
    if not 1 <= port <= 65535 or "%" in host:
        raise UnsafeAddress("공개 TCP 주소만 허용")
    addresses = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    if not addresses or any(not _public(item[4][0]) for item in addresses):
        raise UnsafeAddress("비공개 주소 차단")
    return addresses


def connect_public(host, port, timeout=60, socket_options=None):
    # 검증 뒤 호스트 이름을 다시 넘기지 않는다. 숫자 sockaddr에는 DNS 조회가 없다.
    addresses = resolve_public(host, port)
    last_error = None
    for family, kind, protocol, _, address in addresses:
        sock = socket.socket(family, kind, protocol)
        try:
            sock.settimeout(timeout)
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            for option in socket_options or ():
                sock.setsockopt(*option)
            sock.connect(address)
            return sock
        except OSError as exc:
            last_error = exc
            sock.close()
    raise last_error or OSError("공개 주소 연결 실패")


@contextmanager
def _socket_errors(timeout_error, io_error):
    try:
        yield
    except TimeoutError as exc:
        raise timeout_error("공개 서버 응답 시간 초과") from exc
    except OSError as exc:
        raise io_error("공개 서버 연결 실패") from exc


class PublicStream(httpcore.NetworkStream):
    def __init__(self, sock):
        self.sock = sock

    def read(self, max_bytes, timeout=None):
        with _socket_errors(httpcore.ReadTimeout, httpcore.ReadError):
            self.sock.settimeout(timeout)
            return self.sock.recv(max_bytes)

    def write(self, buffer, timeout=None):
        with _socket_errors(httpcore.WriteTimeout, httpcore.WriteError):
            self.sock.settimeout(timeout)
            self.sock.sendall(buffer)

    def close(self):
        self.sock.close()

    def start_tls(self, ssl_context, server_hostname=None, timeout=None):
        try:
            with _socket_errors(httpcore.ConnectTimeout, httpcore.ConnectError):
                self.sock.settimeout(timeout)
                return PublicStream(ssl_context.wrap_socket(self.sock, server_hostname=server_hostname))
        except Exception:
            self.close()
            raise

    def get_extra_info(self, info):
        if info == "ssl_object" and isinstance(self.sock, ssl.SSLSocket):
            return self.sock
        if info == "client_addr":
            return self.sock.getsockname()
        if info == "server_addr":
            return self.sock.getpeername()
        if info == "socket":
            return self.sock
        if info == "is_readable":
            try:
                return bool(select.select([self.sock], [], [], 0)[0])
            except (OSError, ValueError):
                return True
        return None


class PublicBackend(httpcore.NetworkBackend):
    def connect_tcp(self, host, port, timeout=None, local_address=None, socket_options=None):
        if local_address is not None:
            raise UnsafeAddress("수집 연결의 로컬 주소 지정 금지")
        with _socket_errors(httpcore.ConnectTimeout, httpcore.ConnectError):
            return PublicStream(connect_public(host, port, timeout, socket_options))

    def connect_unix_socket(self, *args, **kwargs):
        raise UnsafeAddress("수집기의 Unix 소켓 접근 금지")


@contextmanager
def _http_errors():
    try:
        yield
    except httpcore.NetworkError as exc:
        raise getattr(httpx, type(exc).__name__)(str(exc)) from exc
    except httpcore.TimeoutException as exc:
        raise getattr(httpx, type(exc).__name__)(str(exc)) from exc
    except httpcore.ProtocolError as exc:
        raise getattr(httpx, type(exc).__name__)(str(exc)) from exc
    except httpcore.UnsupportedProtocol as exc:
        raise httpx.UnsupportedProtocol(str(exc)) from exc


class _ResponseStream(httpx.SyncByteStream):
    def __init__(self, stream):
        self.stream = stream

    def __iter__(self):
        with _http_errors():
            yield from self.stream

    def close(self):
        self.stream.close()


class PublicTransport(httpx.BaseTransport):
    """HTTPX의 요청·쿠키 처리를 유지하고 공개 httpcore 확장점에 연결한다."""

    def __init__(self):
        self.pool = httpcore.ConnectionPool(
            ssl_context=ssl.create_default_context(), network_backend=PublicBackend(),
            max_connections=100, max_keepalive_connections=20, keepalive_expiry=5,
        )

    def handle_request(self, request):
        validate_url(request.url)
        core_request = httpcore.Request(
            method=request.method,
            url=httpcore.URL(scheme=request.url.raw_scheme, host=request.url.raw_host,
                             port=request.url.port, target=request.url.raw_path),
            headers=request.headers.raw, content=request.stream, extensions=request.extensions,
        )
        with _http_errors():
            response = self.pool.handle_request(core_request)
        return httpx.Response(response.status, headers=response.headers,
                              stream=_ResponseStream(response.stream), extensions=response.extensions)

    def close(self):
        self.pool.close()
