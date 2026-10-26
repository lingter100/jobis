"""공개 공고 API의 HTTP·JSON 시간을 측정한다. 원문 본문은 결과에 저장하지 않는다."""
import argparse
import json
import time
from datetime import UTC, datetime
from urllib.parse import quote

import httpx


def measure(client, path):
    start = time.perf_counter()
    try:
        with client.stream("GET", path) as response:
            headers_at = time.perf_counter()
            body = response.read()
            downloaded_at = time.perf_counter()
            value = json.loads(body) if response.status_code == 200 else {}
            parsed_at = time.perf_counter()
            positions = value.get("positions", [])
            return {
                "path": path, "status": response.status_code,
                "headers_ms": round((headers_at - start) * 1000, 2),
                "download_ms": round((downloaded_at - headers_at) * 1000, 2),
                "json_ms": round((parsed_at - downloaded_at) * 1000, 2),
                "total_ms": round((parsed_at - start) * 1000, 2),
                "wire_bytes": response.num_bytes_downloaded, "decoded_bytes": len(body),
                "items": value.get("total"),
                "content_states": [p.get("contentStatus") for p in positions],
                "delivery_states": [p.get("contentDelivery") for p in positions],
            }
    except (httpx.HTTPError, ValueError) as exc:
        return {"path": path, "error": type(exc).__name__}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", required=True)
    parser.add_argument("--posting-id", action="append", default=[])
    parser.add_argument("--samples", type=int, default=3)
    args = parser.parse_args(argv)
    if not 1 <= args.samples <= 20:
        parser.error("samples는 1~20이어야 합니다")
    paths = ["/api/v1/job-postings"] + [f"/api/v1/job-postings/{quote(i, safe='')}" for i in args.posting_id]
    with httpx.Client(base_url=args.base_url.rstrip("/"), timeout=30) as client:
        rows = [{"sample": n + 1, **measure(client, path)} for path in paths for n in range(args.samples)]
    print(json.dumps({
        "measured_at": datetime.now(UTC).isoformat(),
        "scope": "http_and_json_only_not_browser_render_or_model_latency",
        "notes": "실행 전 캐시를 비우지 않음. 첫 표본이 cold임을 보장하지 않으며 미수집 원문 조회는 갱신을 예약할 수 있음.",
        "measurements": rows,
    }, ensure_ascii=False, indent=2))
    return int(any(row.get("status") != 200 for row in rows))


if __name__ == "__main__":
    raise SystemExit(main())
