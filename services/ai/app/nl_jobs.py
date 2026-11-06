"""자연어 추천 질의의 GPU 모델 해석 대기열 (S15P31B103-331).

GPU 서버는 들어오는 연결을 받지 못하고 나가는 연결만 된다. 그래서 GPU 작업자가 이 서버에 먼저 접속해
일감을 가져가고(long poll) 결과를 돌려준다. AI 서비스는 uvicorn 한 프로세스라 메모리 대기열로 충분하다.
일감은 저장하지 않는다(질의 문장은 요청 처리에만 쓴다). 재시작하면 대기 중인 일감은 사라지고 규칙 해석으로 대체된다.
"""
import hmac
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
MAX_PENDING = 20

_lock = threading.Condition()
_queue: deque = deque()
_results: dict = {}
_ids = itertools.count(1)
_last_poll = 0.0


def token_ok(expected, given):
    return bool(expected) and bool(given) and hmac.compare_digest(expected.encode(), given.encode())


def worker_alive():
    return time.monotonic() - _last_poll < WORKER_FRESH_SEC


def ask(text, wait_sec):
    """작업자에게 일감을 맡기고 wait_sec 안에 온 결과를 돌려준다. 없으면 None."""
    with _lock:
        if not worker_alive() or len(_queue) >= MAX_PENDING:
            return None
        job_id = str(next(_ids))
        _queue.append({"id": job_id, "text": text, "at": time.monotonic()})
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


def next_job(wait_sec):
    """작업자의 long poll. wait_sec 안에 일감이 없으면 None."""
    global _last_poll
    with _lock:
        _last_poll = time.monotonic()
        deadline = _last_poll + wait_sec
        while not _queue:
            left = deadline - time.monotonic()
            if left <= 0:
                return None
            _lock.wait(left)
            _last_poll = time.monotonic()
        return _queue.popleft()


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
