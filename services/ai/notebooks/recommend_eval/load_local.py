"""EXP-0178: 로컬 AI 서비스에 여러 명이 동시에 요청할 때의 응답 시간을 잰다. 개발 서버에는 부하를 걸지 않는다.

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


def worker(origin, stop, a, kinds, batch):
    """GPU 작업자 흉내: 일감 묶음을 가져가 잰 속도만큼 기다린 뒤 결과를 돌려준다(순위 먼저, 설명은 뒤)."""
    import httpx

    headers = {"x-nl-worker-token": TOKEN}
    with httpx.Client(base_url=origin, timeout=40) as client:
        while not stop.is_set():
            r = client.get("/api/v1/nl-worker/next", headers=headers, params={"wait": 2, "kinds": kinds, "batch": batch})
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
                    scores = [{"score": round(((i * 7) % 101) / 10, 2), "reason": "이유", "evidence": text[5:25]}
                              for i, text in enumerate(j["postings"])]
                    client.post(f"/api/v1/nl-worker/results/{j['id']}", json={"scores": scores}, headers=headers)


def start_workers(origin, stop, a):
    """--split이면 실제 작업자처럼 순위와 설명을 서로 다른 스레드가 가져간다(작은 리랭커를 쓸 때)."""
    plans = [("rerank", a.batch), ("parse,explain", a.explain_batch)] if a.split else [("parse,rerank,explain", a.batch)]
    for kinds, batch in plans:
        threading.Thread(target=worker, args=(origin, stop, a, kinds, batch), daemon=True).start()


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
    start_workers(origin, stop, a)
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
        # 화면처럼: 다시 정한 순서의 위쪽 공고부터 점수와 함께 보내 설명을 받는다(먼저 first개, 그다음 나머지)
        shown = []
        for body, (_, _, got) in zip(bodies, scores):
            by_id = {c["id"]: c for c in body["candidates"]}
            ordered = [{**by_id[x["id"]], "recommendation": {**by_id[x["id"]]["recommendation"], "ai": x["ai"]}}
                       for x in got.get("items") or [] if x["id"] in by_id][:a.explain]
            if ordered:
                shown.append({**body, "candidates": ordered})
        started = time.perf_counter()
        for label, part in (("위쪽", slice(0, a.first)), ("나머지", slice(a.first, None))):
            asked = [{**body, "candidates": body["candidates"][part]} for body in shown if body["candidates"][part]]
            if not asked:
                continue
            explained = fire(origin, BASE + "/rerank-explain", asked)
            got = sum((body.get("explain") or {}).get("source") == "model" for _, _, body in explained)
            filled = sum(len(body.get("items") or []) for _, _, body in explained)
            stats(f"정밀 추천 설명({label}) {len(asked)}명 #{round_no + 1}", explained,
                  {"model": got, "filled": filled, "sinceRank": round(time.perf_counter() - started, 2)})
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
    r.add_argument("--score-per-sec", type=float, default=80, help="GPU가 초당 점수를 매기는 후보 수(8B 80, 증류 리랭커 850)")
    r.add_argument("--explain-per-sec", type=float, default=39, help="GPU가 초당 쓰는 설명 수(8B, 16건 묶음 39)")
    r.add_argument("--explain", type=int, default=20, help="설명을 요청하는 공고 수(화면에 보이는 수)")
    r.add_argument("--first", type=int, default=10, help="먼저 설명을 받는 위쪽 공고 수")
    r.add_argument("--split", action="store_true", help="순위와 설명을 서로 다른 작업자 스레드가 가져간다")
    r.add_argument("--explain-batch", type=int, default=8, help="--split일 때 한 번에 가져가는 설명 요청 수")
    a = ap.parse_args()
    serve(a) if a.cmd == "serve" else run(a)


if __name__ == "__main__":
    main()
