"""EXP-0177: 로컬 AI 서비스에 여러 명이 동시에 요청할 때의 응답 시간을 잰다. 개발 서버에는 부하를 걸지 않는다.

  # 1) 서버 (다른 터미널). 로컬 수집 DB가 오래돼 마감이 지났으면 --today로 기준 날짜를 맞춘다.
  uv run python notebooks/recommend_eval/load_local.py serve --db data/rec_jobs.db --today 2026-10-27
  # 2) 측정
  uv run python notebooks/recommend_eval/load_local.py run --requests <candidates.jsonl> --users 100

- serve: 이 저장소의 app.main을 uvicorn 한 프로세스로 띄운다(배포와 같은 실행 방식). 흉내 작업자용 토큰 해시를 넣는다.
- run: 기본 추천 → AI 정밀 추천 순위 → 설명 순서로 users건을 한꺼번에 보낸다.
  GPU 대신 흉내 작업자가 일감을 가져가 `후보 수 / --score-per-sec`초 뒤에 점수를 돌려준다(값은 rerank_capacity.py로 잰다).
- 출력에는 시간·건수만 남긴다.
"""
import argparse
import hashlib
import json
import os
import statistics
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

TOKEN = "local-load-test"   # 로컬 시험 전용. 배포 토큰과 무관하다
BASE = "/api/v1/job-postings/recommendations"


def serve(a):
    os.environ["COLLECTOR_DB_PATH"] = str(Path(a.db).resolve())
    os.environ["NL_WORKER_TOKEN_SHA256"] = hashlib.sha256(TOKEN.encode()).hexdigest()
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
    import datetime

    import uvicorn

    from app import main

    if a.today:
        fixed = datetime.date.fromisoformat(a.today)

        class Fixed(datetime.date):
            @classmethod
            def today(cls):
                return fixed

        main.date = Fixed
    uvicorn.run(main.app, host="127.0.0.1", port=a.port, log_level="warning")


def worker(origin, stop, a):
    """GPU 작업자 흉내: 일감 묶음을 가져가 잰 속도만큼 기다린 뒤 결과를 돌려준다(순위 먼저, 설명은 뒤)."""
    import httpx

    headers = {"x-nl-worker-token": TOKEN}
    with httpx.Client(base_url=origin, timeout=40) as client:
        while not stop.is_set():
            r = client.get("/api/v1/nl-worker/next", headers=headers,
                           params={"wait": 2, "kinds": "parse,rerank,explain", "batch": a.batch})
            if r.status_code != 200:
                continue
            body = r.json()
            jobs = body.get("jobs") or [body]
            for kind, speed in (("rerank", a.score_per_sec), ("explain", a.explain_per_sec)):
                part = [j for j in jobs if j["kind"] == kind]
                if not part:
                    continue
                time.sleep(sum(len(j["postings"]) for j in part) / speed)
                for j in part:
                    scores = [{"score": (i * 7) % 11, "reason": "", "evidence": ""} for i in range(len(j["postings"]))]
                    client.post(f"/api/v1/nl-worker/results/{j['id']}", json={"scores": scores}, headers=headers)


def fire(origin, path, bodies):
    """bodies를 한꺼번에 보낸다 → [(HTTP 상태, 초, 응답)]."""
    import httpx

    gate = threading.Barrier(len(bodies))

    def one(body):
        with httpx.Client(base_url=origin, timeout=120) as client:
            gate.wait()
            started = time.perf_counter()
            try:
                r = client.post(path, json=body)
                return r.status_code, time.perf_counter() - started, r.json() if r.status_code == 200 else {}
            except httpx.HTTPError as exc:
                return type(exc).__name__, time.perf_counter() - started, {}

    with ThreadPoolExecutor(len(bodies)) as pool:
        return list(pool.map(one, bodies))


def stats(name, results, extra=None):
    secs = sorted(sec for _, sec, _ in results)
    out = {"n": len(results), "ok": sum(code == 200 for code, _, _ in results),
           "p50": round(statistics.median(secs), 2), "p95": round(secs[int(len(secs) * 0.95) - 1], 2),
           "max": round(secs[-1], 2), **(extra or {})}
    print(f"[load] {name}", json.dumps(out, ensure_ascii=False), flush=True)
    return out


def run(a):
    rows = [json.loads(line) for line in Path(a.requests).read_text(encoding="utf-8").splitlines() if line.strip()]
    requests = [{**rows[i % len(rows)]["request"], "limit": 30} for i in range(a.users)]
    origin, stop = f"http://127.0.0.1:{a.port}", threading.Event()
    threading.Thread(target=worker, args=(origin, stop, a), daemon=True).start()
    fire(origin, BASE, requests[:2])   # 색인·임베딩 모델 준비
    time.sleep(1)
    for round_no in range(a.rounds):
        base = fire(origin, BASE, requests)
        stats(f"기본 추천 {a.users}명 #{round_no + 1}", base,
              {"serverSec": round(statistics.median([b.get("seconds", 0) for _, _, b in base]), 3)})
        bodies = [{"conditions": req["conditions"], "profile": req["profile"], "candidates": got["items"]}
                  for req, (_, _, got) in zip(requests, base) if len(got.get("items") or []) >= 2]
        if not bodies:
            continue
        scores = fire(origin, BASE + "/rerank-scores", bodies)
        reasons = {}
        for _, _, got in scores:
            info = got.get("rerank") or {}
            key = info.get("source") if info.get("source") == "model" else info.get("fallbackReason") or "error"
            reasons[key] = reasons.get(key, 0) + 1
        stats(f"정밀 추천 순위 {len(bodies)}명 #{round_no + 1}", scores, {"result": reasons})
        shown = [{**body, "candidates": body["candidates"][:a.explain]} for body in bodies]
        explained = fire(origin, BASE + "/rerank-explain", shown)
        got = sum((body.get("explain") or {}).get("source") == "model" for _, _, body in explained)
        stats(f"정밀 추천 설명 {len(shown)}명 #{round_no + 1}", explained, {"model": got})
        time.sleep(2)
    stop.set()


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("serve")
    s.add_argument("--db", required=True)
    s.add_argument("--today")
    s.add_argument("--port", type=int, default=8011)
    r = sub.add_parser("run")
    r.add_argument("--requests", required=True, help="rerank_site_collect.py 출력(질의별 request)")
    r.add_argument("--users", type=int, default=100)
    r.add_argument("--rounds", type=int, default=3)
    r.add_argument("--port", type=int, default=8011)
    r.add_argument("--batch", type=int, default=16, help="흉내 작업자가 한 번에 가져가는 일감 수")
    r.add_argument("--score-per-sec", type=float, default=300, help="GPU가 초당 점수를 매기는 후보 수")
    r.add_argument("--explain-per-sec", type=float, default=30, help="GPU가 초당 쓰는 설명 수")
    r.add_argument("--explain", type=int, default=20, help="설명을 요청하는 공고 수(화면에 보이는 수)")
    a = ap.parse_args()
    serve(a) if a.cmd == "serve" else run(a)


if __name__ == "__main__":
    main()
