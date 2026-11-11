"""EXP-0177: 실제 GPU 작업자(nl_query_worker.py)에 여러 명이 한꺼번에 누른 상황을 주고 시간을 잰다 (GPU 서버).

개발 서버를 쓰지 않으려고, 작업자가 접속하는 두 경로(/nl-worker/next, /nl-worker/results)만 흉내 내는 작은 서버를
GPU 서버 안에서 띄운다. 일감의 흐름은 화면과 같다: 순위 요청 → (결과가 오면) 위쪽 first개 설명 → 나머지 설명.
일감을 주는 순서도 app/nl_jobs.py와 같다(순위 먼저, 설명은 들어온 순서).

  python worker_burst_mock.py --candidates candidates.jsonl --users 100 --port 18080 &
  NL_WORKER_ORIGIN=http://127.0.0.1:18080 NL_WORKER_TOKEN=<43자 이상 시험용 값> NL_WORKER_RERANKER=ckpt/rerank-bge-f \\
      python nl_query_worker.py --gpu-mem 0.25
- 작업자의 순위 스레드와 설명 스레드가 모두 접속하면 users명의 순위 요청을 한꺼번에 넣는다.
- 출력에는 시간·건수만 남긴다. 끝나면 스스로 종료한다(작업자는 따로 끝낸다).
"""
import argparse
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

LOCK = threading.Condition()
QUEUE, DONE, SEEN, STATE = [], {}, set(), {"started": None, "users": [], "first": 10, "shown": 20}
PRIORITY = {"rerank": 0, "explain": 1}


def release(users):
    STATE["started"] = time.time()
    for n, (seeker, postings) in enumerate(users):
        QUEUE.append({"id": f"r{n}", "kind": "rerank", "seeker": seeker, "postings": postings, "explain": 0, "float": True})
    LOCK.notify_all()


def on_result(job_id, body):
    """결과가 오면 화면처럼 다음 요청을 넣는다."""
    now = time.time() - STATE["started"]
    DONE[job_id] = now
    kind, n = job_id[0], int(job_id[1:].split("-")[0])
    seeker, postings = STATE["users"][n]
    if kind == "r":
        scores = [s.get("score") if isinstance(s.get("score"), (int, float)) else -1 for s in body.get("scores") or []]
        order = sorted(range(len(scores)), key=lambda i: (-scores[i], i))[:STATE["shown"]]
        STATE.setdefault("order", {})[n] = [(i, scores[i]) for i in order]
        part = STATE["order"][n][:STATE["first"]]
        suffix = "-a"
    elif job_id.endswith("-a"):
        part = STATE["order"][n][STATE["first"]:]
        suffix = "-b"
    else:
        return
    if part:
        QUEUE.append({"id": f"e{n}{suffix}", "kind": "explain", "seeker": seeker, "postings": [postings[i] for i, _ in part],
                      "scores": [s for _, s in part]})
        LOCK.notify_all()
    else:
        DONE[f"e{n}{suffix}"] = now


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        query = parse_qs(urlparse(self.path).query)
        kinds = (query.get("kinds") or ["parse"])[0].split(",")
        batch, wait = int((query.get("batch") or ["1"])[0]), int((query.get("wait") or ["20"])[0])
        with LOCK:
            SEEN.update(kinds)
            if STATE["started"] is None and {"rerank", "explain"} <= SEEN:
                release(STATE["users"])
            deadline = time.time() + wait
            while True:
                waiting = sorted((j for j in QUEUE if j["kind"] in kinds), key=lambda j: PRIORITY[j["kind"]])[:batch]
                if waiting or time.time() >= deadline:
                    break
                LOCK.wait(deadline - time.time())
            for job in waiting:
                QUEUE.remove(job)
        if not waiting:
            self.send_response(204)
            self.end_headers()
            return
        data = json.dumps({"jobs": waiting}, ensure_ascii=False).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        with LOCK:
            on_result(self.path.rsplit("/", 1)[-1], body)
        data = b'{"ok":true}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


def summary(values):
    values = sorted(values)
    return {"n": len(values), "p50": round(values[len(values) // 2], 2), "p95": round(values[int(len(values) * 0.95) - 1], 2),
            "max": round(values[-1], 2)} if values else {"n": 0}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path, required=True)
    ap.add_argument("--users", type=int, default=100)
    ap.add_argument("--port", type=int, default=18080)
    ap.add_argument("--first", type=int, default=10)
    ap.add_argument("--timeout", type=int, default=300)
    ap.add_argument("--connect-timeout", type=int, default=300, help="작업자가 이 시간 안에 접속하지 않으면 끝낸다")
    a = ap.parse_args()
    rows = [json.loads(line) for line in a.candidates.read_text(encoding="utf-8").splitlines() if line.strip()]
    rows = [r for r in rows if len(r["items"]) >= 2]
    STATE["users"] = [(rows[i % len(rows)]["seeker"], [it["posting"] for it in rows[i % len(rows)]["items"]]) for i in range(a.users)]
    STATE["first"] = a.first
    server = ThreadingHTTPServer(("127.0.0.1", a.port), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("[burst] 작업자 접속 대기", flush=True)
    deadline, opened = None, time.time()
    while True:
        time.sleep(0.5)
        with LOCK:
            if STATE["started"] is None:
                if time.time() - opened > a.connect_timeout:
                    print("[burst] 작업자가 접속하지 않아 끝낸다", flush=True)
                    return
                continue
            deadline = deadline or time.time() + a.timeout
            need = {f"r{n}" for n in range(a.users)} | {f"e{n}-a" for n in range(a.users)} | {f"e{n}-b" for n in range(a.users)}
            if need <= set(DONE) or time.time() > deadline:
                break
    with LOCK:
        pairs = sum(len(p) for _, p in STATE["users"])
        print("[burst]", json.dumps({
            "users": a.users, "candidates": pairs,
            "rank": summary([v for k, v in DONE.items() if k[0] == "r"]),
            "explainFirst": summary([v for k, v in DONE.items() if k.endswith("-a")]),
            "explainRest": summary([v for k, v in DONE.items() if k.endswith("-b")]),
            "unfinished": a.users * 3 - len(DONE)}), flush=True)
    print("[burst] DONE", flush=True)


if __name__ == "__main__":
    main()
