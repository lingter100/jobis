import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function compile(name) {
  return ts.transpileModule(
    readFileSync(new URL(`../../src/features/job-posting/${name}.ts`, import.meta.url), "utf8"),
    {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    },
  ).outputText;
}
const refresh = {};
vm.runInNewContext(compile("content-refresh"), { exports: refresh });
const posting = (state, content) => ({
  positions: [{ content, contentDelivery: { refreshState: state } }],
});

function harness(responses, { list = false } = {}) {
  let clock = 0;
  const timers = new Map();
  const updates = [];
  const cleanups = [];
  let calls = 0;
  const signals = [];
  let nextId = 0;
  const api = {};
  vm.runInNewContext(compile("api"), {
    exports: api,
    Date: class extends Date { static now() { return clock; } },
    AbortController,
    process: { env: {} },
    setTimeout: (fn, delay) => {
      const id = ++nextId;
      timers.set(id, { fn, delay });
      return id;
    },
    clearTimeout: (id) => timers.delete(id),
    fetch: async (_url, { signal }) => {
      signals.push(signal);
      let result = responses[Math.min(calls++, responses.length - 1)];
      if (typeof result === "function") result = await result(signal);
      if (result instanceof Error) throw result;
      return { ok: true, json: async () => result };
    },
    require: (name) => {
      if (name === "./content-refresh") return refresh;
      if (name === "./metadata") return { applyPostingMetadata: (postings) => postings };
      assert.equal(name, "react");
      return {
        useState: (initial) => [initial, (value) => updates.push(value)],
        useEffect: (effect) => {
          const cleanup = effect();
          if (typeof cleanup === "function") cleanups.push(cleanup);
        },
      };
    },
  });
  if (list) api.useJobPostings();
  else api.useJobPosting("example");
  return {
    updates,
    timers,
    signals,
    mountList: () => api.useJobPostings(),
    setClock: (value) => { clock = value; },
    calls: () => calls,
    cleanup: () => cleanups.forEach((cleanup) => cleanup()),
    advance: async () => {
      await setImmediate();
      const timer = [...timers.entries()][0];
      if (timer) {
        timers.delete(timer[0]);
        timer[1].fn();
      }
      await setImmediate();
    },
  };
}

test("준비 중인 원문이 도착하면 재조회를 멈추고 본문을 표시한다", async () => {
  const h = harness([posting("queued"), posting("not_needed", "<p>모집 내용</p>")]);
  await h.advance();
  assert.equal(h.calls(), 2);
  assert.equal(h.updates.at(-1).value.data.positions[0].content, "<p>모집 내용</p>");
  assert.equal(h.timers.size, 0);
});

test("90초보다 늦게 원문이 도착해도 자동으로 표시하고 멈춘다", async () => {
  const h = harness([
    ...Array.from({ length: 6 }, () => posting("running")),
    posting("not_needed", "<p>늦게 도착한 모집 요강</p>"),
  ]);
  for (let i = 0; i < 8; i++) await h.advance();
  assert.equal(h.calls(), 7);
  assert.equal(h.updates.at(-1).value.data.positions[0].content, "<p>늦게 도착한 모집 요강</p>");
  assert.equal(h.timers.size, 0);
});

test("재조회 실패 시 이미 표시한 공고를 오류 화면으로 바꾸지 않는다", async () => {
  const h = harness([posting("deferred"), new Error("network")]);
  await h.advance();
  assert.equal(h.updates.at(-1).value.status, "ready");
  assert.equal(h.updates.length, 1);
});

test("상세 화면을 떠나면 예약된 재조회를 취소한다", async () => {
  const h = harness([posting("queued")]);
  await setImmediate();
  h.cleanup();
  assert.equal(h.timers.size, 0);
  assert.equal(h.calls(), 1);
});

test("갱신할 원문이 없는 공고는 반복 조회하지 않는다", () => {
  for (const state of ["not_needed", undefined])
    assert.equal(refresh.needsContentRefresh(posting(state)), false);
});


test("일시적인 재조회 실패 뒤에도 준비된 원문을 가져온다", async () => {
  const h = harness([posting("queued"), new Error("network"), posting("not_needed", "<p>복구된 원문</p>")]);
  await h.advance();
  assert.equal(h.updates.at(-1).value.status, "ready");
  await h.advance();
  assert.equal(h.calls(), 3);
  assert.equal(h.updates.at(-1).value.data.positions[0].content, "<p>복구된 원문</p>");
  assert.equal(h.timers.size, 0);
});

test("타임아웃된 요청 신호를 다음 원문 요청에 재사용하지 않는다", async () => {
  const hanging = (signal) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new Error("timeout")), { once: true });
  });
  const h = harness([posting("queued"), hanging, posting("not_needed", "<p>타임아웃 후 원문</p>")]);
  await h.advance();
  await h.advance();
  assert.equal(h.signals[1].aborted, true);
  await h.advance();
  assert.equal(h.calls(), 3);
  assert.equal(h.signals[2].aborted, false);
  assert.equal(h.updates.at(-1).value.data.positions[0].content, "<p>타임아웃 후 원문</p>");
});


test("목록에 재진입하면 최근 결과를 바로 표시하고 전체 다운로드를 반복하지 않는다", async () => {
  const h = harness([{ items: [{ id: "one" }], total: 1 }], { list: true });
  await setImmediate();
  const next = h.mountList();
  assert.equal(next.status, "ready");
  assert.equal(next.data.items[0].id, "one");
  assert.equal(h.calls(), 1);
  h.cleanup();
});

test("목록 갱신 실패는 최근 목록을 보존하되 오래된 결과를 무기한 표시하지 않는다", async () => {
  const h = harness([{ items: [{ id: "one" }], total: 1 }, new Error("network")], { list: true });
  await setImmediate();
  h.setClock(31000);
  assert.equal(h.mountList().status, "ready");
  await setImmediate();
  assert.equal(h.calls(), 2);
  assert.equal(h.updates.at(-1).value.status, "ready");
  h.setClock(301000);
  assert.equal(h.mountList().status, "loading");
  await setImmediate();
  assert.equal(h.updates.at(-1).value.status, "error");
  h.cleanup();
});
