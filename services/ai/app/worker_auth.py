"""GPU 작업자 인증 (ADR-0147·0148).

서버에는 작업자 토큰의 SHA-256 해시만 둔다. 서버 설정 파일이나 환경 변수가 유출돼도 토큰 원문은 알 수 없고,
작업자는 원문을 헤더로 보내 서버가 해시해 비교한다(상수 시간 비교). 토큰은 GPU 쪽에서 난수로 만들고
해시만 서버 관리자에게 전달한다(services/ai/scripts/worker_token.py).
"""
import hashlib
import hmac
import os
import re

HEX64 = re.compile(r"[0-9a-f]{64}\Z")


def configured(name):
    """환경 변수의 해시 값. 형식이 틀리면 설정되지 않은 것으로 본다(오설정으로 열리지 않게)."""
    value = os.environ.get(name, "").strip().lower()
    return value if HEX64.match(value) else ""


def digest(token):
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def check(expected_hex, given):
    """expected_hex가 비었거나 토큰이 없으면 거부한다."""
    if not expected_hex or not given or len(given) > 256:
        return False
    return hmac.compare_digest(digest(given), expected_hex)
