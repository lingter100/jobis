"""자연어 추천 질의의 GPU 모델 해석 대기열 (S15P31B103-331).

GPU 서버는 들어오는 연결을 받지 못하고 나가는 연결만 된다. 그래서 GPU 작업자가 이 서버에 먼저 접속해
일감을 가져가고(long poll) 결과를 돌려준다. AI 서비스는 uvicorn 한 프로세스라 메모리 대기열로 충분하다.
일감은 저장하지 않는다(질의 문장은 요청 처리에만 쓴다). 재시작하면 대기 중인 일감은 사라지고 규칙 해석으로 대체된다.

일감 종류(S15P31B103-348): parse(문장 해석), rerank(AI 정밀 추천의 순위), explain(순위가 나온 뒤 채우는 판단·근거).
작업자는 가져갈 때 처리할 수 있는 종류를 알리고(kinds), 서버는 그 종류만 준다. 종류를 알리지 않는 이전 작업자는 parse만 받는다.
사용자가 기다리는 parse·rerank를 먼저 주고, 기다리지 않아도 되는 explain은 그 뒤에 준다(EXP-0176).
"""
import itertools
import threading
import time
from collections import deque

from app.job_postings import CATEGORY_PATTERNS, DEFAULT_CATEGORY
from app.recommend import REGION_NAMES

ALLOWED = {
    "categories": [name for name, _ in CATEGORY_PATTERNS] + [DEFAULT_CATEGORY],
    "employmentTypes": ["신입", "경력", "정규직", "인턴", "계약직"],
    "companyTypes": ["대기업", "공기업", "중견기업", "기타기업"],
    "regions": list(REGION_NAMES),
}
WORKER_FRESH_SEC = 30  # 마지막 가져가기 이후 이 시간 안이면 작업자가 살아 있다고 본다
MAX_PENDING = 256        # 가져가기를 기다리는 일감 수의 상한(순위·설명 각 128건, EXP-0178)

_lock = threading.Condition()
_queue: deque = deque()
_results: dict = {}
_ids = itertools.count(1)
_last_poll = {}           # 일감 종류별로, 그 종류를 처리하는 작업자의 마지막 가져가기
KINDS = ("parse", "rerank", "explain")
PRIORITY = {"parse": 0, "rerank": 0, "explain": 1}   # 작은 값이 먼저. 같은 값은 들어온 순서


def worker_alive(kind="parse"):
    return time.monotonic() - _last_poll.get(kind, 0.0) < WORKER_FRESH_SEC


def ask(text, wait_sec):
    """작업자에게 문장 해석을 맡기고 wait_sec 안에 온 결과를 돌려준다. 없으면 None."""
    return _ask("parse", {"text": text}, wait_sec)


def ask_rerank(seeker, postings, wait_sec, explain=None):
    """작업자에게 후보 공고 재순위를 맡긴다. 재순위를 처리하는 작업자가 없거나 늦으면 None.
    explain=0이면 점수만 받는다(판단·근거는 ask_explain으로 따로 받는다)."""
    payload = {"seeker": seeker, "postings": postings}
    if explain is not None:
        payload["explain"] = explain
    return _ask("rerank", payload, wait_sec)


def ask_explain(seeker, postings, wait_sec, scores=None):
    """작업자에게 공고들의 판단·근거 문장을 맡긴다. 처리하는 작업자가 없거나 늦으면 None.
    scores는 공고마다 화면에 이미 보이는 점수다(없으면 None). 있으면 그 점수에 맞는 문장을 쓴다."""
    payload = {"seeker": seeker, "postings": postings}
    if scores and any(score is not None for score in scores):
        payload["scores"] = scores
    return _ask("explain", payload, wait_sec)


def _ask(kind, payload, wait_sec):
    with _lock:
        if not worker_alive(kind) or len(_queue) >= MAX_PENDING:
            return None
        job_id = str(next(_ids))
        _queue.append({"id": job_id, "kind": kind, **payload, "at": time.monotonic()})
        _lock.notify_all()
        deadline = time.monotonic() + wait_sec
        while job_id not in _results:
            left = deadline - time.monotonic()
            if left <= 0:
                break
            _lock.wait(left)
        result = _results.pop(job_id, None)
        if result is None:
            # 늦게 온 결과가 쌓이지 않게 아직 안 가져간 일감은 지운다
            for job in list(_queue):
                if job["id"] == job_id:
                    _queue.remove(job)
        return result


def next_job(wait_sec, kinds=("parse",)):
    """작업자의 long poll. kinds에 있는 종류의 일감 하나를 준다. wait_sec 안에 일감이 없으면 None."""
    jobs = next_jobs(wait_sec, kinds, 1)
    return jobs[0] if jobs else None


def next_jobs(wait_sec, kinds=("parse",), limit=1):
    """작업자의 long poll. 첫 일감이 올 때까지 기다리고, 그때 쌓여 있는 일감을 limit개까지 함께 준다.

    작업자가 일감을 차례로 처리하면 동시 요청 수만큼 대기가 늘어난다(EXP-0170 6.6: 동시 8건 최대 13.6초).
    처리 중 쌓인 일감을 한 번에 가져가 모델에 한 묶음으로 넣게 한다(EXP-0174).
    사용자가 기다리는 종류(PRIORITY 0)를 먼저 고르고, 남는 자리에 explain을 넣는다(EXP-0176).

    작업자가 살아 있다는 기록은 요청이 들어올 때만 남긴다. 기다리다 깨어날 때마다 갱신하면,
    작업자가 죽은 뒤에도 서버에 남은 대기 요청이 끝날 때까지(최대 wait_sec) 살아 있는 것처럼 보여
    사용자가 모델 대기 시간(8초)을 헛되이 기다린다(EXP-0166 E4).
    """
    with _lock:
        now = time.monotonic()
        for kind in kinds:
            _last_poll[kind] = now
        deadline = now + wait_sec
        while True:
            waiting = sorted((j for j in _queue if j["kind"] in kinds), key=lambda j: PRIORITY[j["kind"]])
            jobs = waiting[:max(1, limit)]
            if jobs:
                for job in jobs:
                    _queue.remove(job)
                return jobs
            left = deadline - time.monotonic()
            if left <= 0:
                return []
            _lock.wait(left)


def submit(job_id, result):
    with _lock:
        _results[job_id] = result
        if len(_results) > MAX_PENDING * 2:  # 기다리는 사람이 없는 늦은 결과는 버린다
            for key in list(_results)[: len(_results) - MAX_PENDING]:
                _results.pop(key, None)
        _lock.notify_all()


def clean(parsed):
    """모델 출력은 신뢰하지 않는다. 화면 선택지에 있는 값과 길이 제한을 넘지 않는 값만 남긴다."""
    if not isinstance(parsed, dict):
        return None
    cond = parsed.get("conditions") if isinstance(parsed.get("conditions"), dict) else {}
    prof = parsed.get("profile") if isinstance(parsed.get("profile"), dict) else {}
    out = {key: [v for v in dict.fromkeys(cond.get(key) or []) if v in allowed] for key, allowed in ALLOWED.items()}
    skills = [s.strip() for s in prof.get("skills") or [] if isinstance(s, str) and 0 < len(s.strip()) <= 100]
    return {"conditions": out, "skills": list(dict.fromkeys(skills))[:20]}
