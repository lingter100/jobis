import asyncio

import pytest
from fastapi import HTTPException

from app.ai.model_gate import ModelGate


def run(coroutine):
    return asyncio.run(coroutine)


def test_runs_up_to_limit_together_and_queues_the_rest():
    async def scenario():
        gate = ModelGate(limit=2, wait=2, queue=4)
        peak = 0
        order = []

        async def work(name):
            nonlocal peak
            async with gate.use("BUSY"):
                peak = max(peak, gate.running)
                await asyncio.sleep(0.05)
                order.append(name)

        await asyncio.gather(*(work(index) for index in range(5)))
        return gate, peak, order

    gate, peak, order = run(scenario())
    # 둘까지 함께 실행하고, 나머지는 거절하지 않고 기다렸다가 모두 끝낸다.
    assert peak == 2 and sorted(order) == [0, 1, 2, 3, 4]
    assert gate.running == 0 and gate.waiting == 0


def test_rejects_when_queue_is_full_or_wait_runs_out():
    async def scenario():
        gate = ModelGate(limit=1, wait=0.05, queue=1)
        release = asyncio.Event()
        results = []

        async def hold():
            async with gate.use("BUSY"):
                await release.wait()

        async def attempt():
            try:
                async with gate.use("BUSY"):
                    results.append("ran")
            except HTTPException as error:
                results.append((error.status_code, error.detail))

        holder = asyncio.create_task(hold())
        await asyncio.sleep(0)
        # 첫 요청은 기다리다 시간이 끝나고, 둘째는 대기 자리가 없어 곧바로 거절된다.
        await asyncio.gather(attempt(), attempt())
        release.set()
        await holder
        return gate, results

    gate, results = run(scenario())
    assert results == [(429, "BUSY"), (429, "BUSY")]
    assert gate.running == 0 and gate.waiting == 0


def test_slot_is_released_when_work_fails():
    async def scenario():
        gate = ModelGate(limit=1, wait=0, queue=0)
        with pytest.raises(ValueError):
            async with gate.use("BUSY"):
                raise ValueError("synthetic")
        async with gate.use("BUSY"):
            return gate.running

    assert run(scenario()) == 1


def test_invalid_settings_fall_back_to_defaults(monkeypatch):
    monkeypatch.setenv("LOCAL_MODEL_CONCURRENCY", "0")
    monkeypatch.setenv("LOCAL_MODEL_QUEUE_WAIT_SECONDS", "many")
    monkeypatch.setenv("LOCAL_MODEL_QUEUE_LIMIT", "9999")
    gate = ModelGate()
    assert (gate.limit, gate.wait, gate.queue) == (4, 8.0, 16)
