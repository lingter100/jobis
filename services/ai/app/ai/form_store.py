"""중앙 관찰 저장 API 소비자(계약 제안). DB 직접 쓰기·SQLite 대체 저장은 없다."""

import re
from urllib.parse import urlsplit

import httpx

from .form_observation import FormObservation


class StoreError(Exception):
    pass


def store_observation(
    observation: FormObservation, *, endpoint: str, token: str, client: httpx.Client | None = None
) -> dict:
    """승인된 중앙 endpoint를 운영자가 공급한다. 미구현 endpoint는 성공 처리하지 않는다.

    POST 응답 소실은 저장 여부 불명이다. 재시도할 때 같은 관찰을 사용해야 한다.
    GET 재조회까지 같은 해시가 확인돼야 stored를 반환한다.
    """
    observation = FormObservation.model_validate(observation.model_dump())
    parsed = urlsplit(endpoint)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or not parsed.path.startswith("/internal/")
        or any(ord(c) < 33 for c in endpoint)
        or not token.strip()
        or "\n" in token
        or "\r" in token
    ):
        raise ValueError("합의된 HTTPS 내부 API 주소와 인증이 필요하다")
    if client is None:
        with httpx.Client(timeout=20, trust_env=False) as fresh:
            return store_observation(observation, endpoint=endpoint, token=token, client=fresh)
    digest = observation.observation_sha256
    headers = {"Authorization": "Bearer " + token, "Idempotency-Key": digest}
    try:
        response = client.post(endpoint, json=observation.model_dump(), headers=headers, follow_redirects=False)
    except httpx.HTTPError as exc:
        raise StoreError("STORE_OUTCOME_UNKNOWN") from exc
    if response.status_code in {401, 403}:
        raise StoreError("STORE_AUTH_REJECTED")
    if response.status_code in {404, 405, 501}:
        raise StoreError("STORE_API_NOT_AVAILABLE")
    if response.status_code == 409:
        raise StoreError("STORE_CONFLICT")
    if response.status_code not in {200, 201}:
        raise StoreError("STORE_OUTCOME_UNKNOWN")
    try:
        receipt = response.json()
        if (
            receipt.get("observationSha256") != digest
            or receipt.get("status") != "stored"
            or not isinstance(receipt.get("observationId"), str)
            or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]{0,99}", receipt["observationId"])
        ):
            raise ValueError()
        readback = client.get(
            endpoint.rstrip("/") + "/" + receipt["observationId"],
            headers={"Authorization": headers["Authorization"]},
            follow_redirects=False,
        )
        if readback.status_code != 200:
            raise ValueError()
        stored = readback.json()
        restored = FormObservation.model_validate(stored["observation"])
        if stored.get("observationId") != receipt["observationId"] or restored != observation:
            raise ValueError()
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as exc:
        raise StoreError("STORE_READBACK_UNCONFIRMED") from exc
    return {
        "status": "stored",
        "observationId": receipt["observationId"],
        "observationSha256": digest,
        "readbackVerified": True,
        "reviewApproved": False,
    }
