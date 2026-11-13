"""로컬 GPU 모델 호출의 동시 실행 수를 정하고, 자리가 없으면 잠깐 기다리게 한다.

이전에는 자동 입력의 모델 호출 전체가 자리 하나를 나눠 쓰고, 바쁘면 곧바로 429로 거절했다.
그러면 두 사람이 동시에 자동 입력을 쓸 때 한쪽 작업이 끊긴다. 추론 서버는 여러 요청을
함께 처리할 수 있으므로, 여기서는 정해진 수까지 함께 실행하고 넘치는 요청만 짧게 기다리게 한다.
"""
import asyncio
import os
from contextlib import asynccontextmanager

from fastapi import HTTPException


def _number(name, default, low, high):
    try:
        value = float(os.environ.get(name, "") or default)
    except ValueError:
        return default
    return value if low <= value <= high else default


class ModelGate:
    """동시에 실행할 수 있는 수(limit)와 기다릴 수 있는 수(queue)·시간(wait)을 가진 문."""

    def __init__(self, limit=None, wait=None, queue=None):
        # 호출 측 HTTP 제한(35~40초)과 모델 호출 제한(25초) 사이에 들어오도록 기다림은 최대 8초로 둔다.
        self.limit = int(limit if limit is not None else _number("LOCAL_MODEL_CONCURRENCY", 4, 1, 64))
        self.wait = float(wait if wait is not None else _number("LOCAL_MODEL_QUEUE_WAIT_SECONDS", 8, 0, 8))
        self.queue = int(queue if queue is not None else _number("LOCAL_MODEL_QUEUE_LIMIT", 16, 0, 256))
        self.running = 0
        self.waiting = 0
        self._free = asyncio.Condition()

    def locked(self):
        """지금 들어오면 기다릴 자리도 없는지."""
        return self.running >= self.limit and self.waiting >= self.queue

    @asynccontextmanager
    async def use(self, busy_code):
        """자리를 얻어 실행한다. 기다려도 자리가 나지 않으면 429(busy_code)로 끝낸다."""
        async with self._free:
            if self.running >= self.limit:
                if self.waiting >= self.queue or self.wait <= 0:
                    raise HTTPException(429, busy_code)
                self.waiting += 1
                try:
                    async with asyncio.timeout(self.wait):
                        await self._free.wait_for(lambda: self.running < self.limit)
                except TimeoutError:
                    raise HTTPException(429, busy_code) from None
                finally:
                    self.waiting -= 1
            self.running += 1
        try:
            yield
        finally:
            async with self._free:
                self.running -= 1
                self._free.notify()
