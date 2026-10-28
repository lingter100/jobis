import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(source, additions = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(source, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process: { env: {} },
    Error,
    TypeError,
    AbortSignal,
    AbortController,
    setTimeout,
    clearTimeout,
    ...additions,
  });
  return exports;
}
const apiSource = "../../src/features/personal-api.ts";
const storeSource = "../../src/features/favorites/store.ts";
const favorite = {
  postingId: "source-1",
  companyName: "시험 회사",
  title: "시험 공고",
  createdAt: "2026-10-27T00:00:00Z",
  deadlineAt: null,
  availability: "AVAILABLE",
};
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function makeStore(api = {}) {
  const { createFavoriteStore } = load(storeSource);
  return createFavoriteStore({
    list: async () => ({ items: [], total: 0 }),
    add: async () => favorite,
    remove: async () => {},
    ...api,
  });
}

test("개인 자료 쓰기는 CSRF·세션을 사용하고 회원 ID를 전송하지 않는다", async () => {
  const calls = [];
  const { personalRequest } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () =>
          calls.length === 1 ? { token: "csrf", headerName: "X-XSRF-TOKEN" } : favorite,
      };
    },
  });
  await personalRequest("/favorites/source-1", new AbortController().signal, "PUT");
  assert.match(calls[0].url, /auth\/csrf$/);
  assert.equal(calls[1].options.method, "PUT");
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.cache, "no-store");
  assert.equal(calls[1].options.headers["X-XSRF-TOKEN"], "csrf");
  assert.equal(calls[1].options.body, undefined);
});

test("계정이 바뀌어 취소되면 늦은 CSRF 응답 뒤 쓰기를 전송하지 않는다", async () => {
  const csrf = deferred();
  let calls = 0;
  const { personalRequest } = load(apiSource, {
    fetch: async () => {
      calls++;
      return csrf.promise;
    },
  });
  const account = new AbortController();
  const request = personalRequest("/favorites/source-1", account.signal, "PUT");
  account.abort();
  csrf.resolve({
    ok: true,
    status: 200,
    json: async () => ({ token: "csrf", headerName: "X-CSRF" }),
  });
  await assert.rejects(request);
  assert.equal(calls, 1);
});

test("인증 만료 응답의 상태·코드를 보존한다", async () => {
  const { personalRequest } = load(apiSource, {
    fetch: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ code: "AUTHENTICATION_REQUIRED", message: "로그인이 필요합니다." }),
    }),
  });
  await assert.rejects(
    personalRequest("/notifications", new AbortController().signal),
    (error) => error.status === 401 && error.code === "AUTHENTICATION_REQUIRED",
  );
});

test("응답 지연은 성공 처리하지 않고 저장 상태 재확인을 안내한다", async () => {
  let expire;
  const { personalRequest } = load(apiSource, {
    setTimeout: (callback) => {
      expire = callback;
      return 1;
    },
    clearTimeout: () => {},
    fetch: (_url, { signal }) =>
      new Promise((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(new Error("timeout"))),
      ),
  });
  const request = personalRequest("/favorites", new AbortController().signal);
  expire();
  await assert.rejects(
    request,
    (error) => error.code === "REQUEST_TIMEOUT" && error.message.includes("저장 상태"),
  );
});

test("빠른 연속 클릭은 쓰기 한 번만 보내고 서버 성공 후 별을 반영한다", async () => {
  const saved = deferred();
  let writes = 0;
  const store = makeStore({
    add: async () => {
      writes++;
      return saved.promise;
    },
  });
  const stop = store.start();
  await tick();
  const first = store.toggle("source-1");
  const second = store.toggle("source-1");
  assert.equal(writes, 1);
  assert.equal(store.getSnapshot().ids.has("source-1"), false);
  assert.equal(store.getSnapshot().pending.has("source-1"), true);
  saved.resolve(favorite);
  await Promise.all([first, second]);
  assert.equal(store.getSnapshot().ids.has("source-1"), true);
  assert.equal(store.getSnapshot().pending.size, 0);
  stop();
});

test("이전 목록 요청이 늦어도 방금 저장한 공고를 덮어쓰지 않는다", async () => {
  const delayed = deferred();
  let calls = 0;
  const store = makeStore({
    list: async () => (++calls === 1 ? { items: [], total: 0 } : delayed.promise),
  });
  const stop = store.start();
  await tick();
  const refresh = store.refresh();
  await store.toggle("source-1");
  delayed.resolve({ items: [], total: 0 });
  await refresh;
  assert.equal(store.getSnapshot().ids.has("source-1"), true);
  stop();
});

test("저장 실패는 기존 값 유지·재조회 전 토글 차단·재시도를 제공한다", async () => {
  let writes = 0;
  const store = makeStore({
    remove: async () => {
      writes++;
      throw new Error("저장 실패");
    },
    list: async () => ({ items: [favorite], total: 1 }),
  });
  const stop = store.start();
  await tick();
  await store.toggle("source-1");
  await store.toggle("source-1");
  assert.equal(writes, 1);
  assert.equal(store.getSnapshot().ids.has("source-1"), true);
  assert.equal(store.getSnapshot().status, "error");
  await store.refresh();
  assert.equal(store.getSnapshot().status, "ready");
  stop();
});

test("계정이 바뀌면 이전 요청을 취소하고 늦은 응답을 반영하지 않는다", async () => {
  const delayed = deferred();
  let oldSignal;
  const oldStore = makeStore({
    list: async (signal) => {
      oldSignal = signal;
      return delayed.promise;
    },
  });
  const stop = oldStore.start();
  stop();
  const newStore = makeStore();
  const stopNew = newStore.start();
  await tick();
  delayed.resolve({ items: [favorite], total: 1 });
  await tick();
  assert.equal(oldSignal.aborted, true);
  assert.equal(oldStore.getSnapshot().items.length, 0);
  assert.equal(newStore.getSnapshot().items.length, 0);
  stopNew();
});

test("인증 만료 시 기존 즐겨찾기를 화면 캐시에서 제거한다", async () => {
  let expired = false;
  const store = makeStore({
    list: async () => {
      if (expired) throw Object.assign(new Error("로그인 필요"), { status: 401 });
      return { items: [favorite], total: 1 };
    },
  });
  const stop = store.start();
  await tick();
  expired = true;
  await store.refresh();
  assert.equal(store.getSnapshot().items.length, 0);
  assert.equal(store.getSnapshot().ids.size, 0);
  stop();
});

test("대표 공고 ID가 바뀌어도 별을 표시하고 저장된 원본 ID로 해제한다", async () => {
  const removed = [];
  const store = makeStore({
    list: async () => ({
      items: [{ ...favorite, postingAliases: ["current-1", "source-1"] }],
      total: 1,
    }),
    remove: async (id) => removed.push(id),
  });
  const stop = store.start();
  await tick();
  assert.equal(store.getSnapshot().ids.has("current-1"), true);
  await store.toggle("current-1");
  assert.deepEqual(removed, ["source-1"]);
  assert.equal(store.getSnapshot().ids.size, 0);
  stop();
});

test("겹치는 과거 저장 행을 모두 해제한 뒤 서버 목록을 다시 확인한다", async () => {
  const removed = [];
  let reads = 0;
  const store = makeStore({
    list: async () => ({
      items:
        ++reads === 1
          ? [
              { ...favorite, postingAliases: ["current-1"] },
              { ...favorite, postingId: "source-2", postingAliases: ["current-1"] },
            ]
          : [],
      total: reads === 1 ? 2 : 0,
    }),
    remove: async (id) => removed.push(id),
  });
  const stop = store.start();
  await tick();
  await store.toggle("current-1");
  assert.deepEqual(removed, ["source-1", "source-2"]);
  assert.equal(reads, 2);
  assert.equal(store.getSnapshot().ids.size, 0);
  stop();
});

test("겹치는 행 일부만 해제된 경우 전체 성공으로 표시하지 않는다", async () => {
  let removed = 0;
  const store = makeStore({
    list: async () => ({
      items: [
        { ...favorite, postingAliases: ["current-1"] },
        { ...favorite, postingId: "source-2", postingAliases: ["current-1"] },
      ],
      total: 2,
    }),
    remove: async () => {
      if (++removed === 2) throw new Error("통신 실패");
    },
  });
  const stop = store.start();
  await tick();
  await store.toggle("current-1");
  assert.equal(store.getSnapshot().status, "error");
  assert.equal(store.getSnapshot().ids.has("current-1"), true);
  assert.equal(store.getSnapshot().pending.size, 0);
  stop();
});

test("중복 행 해제 후 재조회 중 다른 공고를 저장해도 완료한 해제가 되돌아가지 않는다", async () => {
  const delayed = deferred();
  let reads = 0;
  const store = makeStore({
    list: async () =>
      ++reads === 1
        ? {
            items: [
              { ...favorite, postingAliases: ["current-1"] },
              { ...favorite, postingId: "source-2", postingAliases: ["current-1"] },
            ],
            total: 2,
          }
        : delayed.promise,
    add: async () => ({ ...favorite, postingId: "independent" }),
  });
  const stop = store.start();
  await tick();
  const removal = store.toggle("current-1");
  await tick();
  await store.toggle("independent");
  delayed.resolve({ items: [], total: 0 });
  await removal;
  assert.equal(store.getSnapshot().ids.has("current-1"), false);
  assert.equal(store.getSnapshot().ids.has("independent"), true);
  stop();
});

test("추가 API가 기존 원본 행을 반환해도 목록에 중복으로 넣지 않는다", async () => {
  const store = makeStore({
    list: async () => ({ items: [favorite], total: 1 }),
    add: async () => ({ ...favorite, postingAliases: ["current-1"] }),
  });
  const stop = store.start();
  await tick();
  await store.toggle("current-1");
  assert.equal(store.getSnapshot().items.length, 1);
  assert.equal(store.getSnapshot().ids.has("current-1"), true);
  stop();
});

test("즐겨찾기·알림 클라이언트는 ID를 경로 인코딩하고 읽음 API를 호출한다", async () => {
  const calls = [];
  const dependency = {
    personalRequest: (...args) => {
      calls.push(args);
      return Promise.resolve({});
    },
  };
  const { favoritesApi } = load("../../src/features/favorites/api.ts", {
    require: () => dependency,
  });
  const { notificationApi } = load("../../src/features/notification/api.ts", {
    require: () => dependency,
  });
  const signal = new AbortController().signal;
  await favoritesApi.add("source/a?b", signal);
  await notificationApi.read("notice/a", signal);
  await notificationApi.list(signal, 50);
  assert.equal(calls[0][0], "/favorites/source%2Fa%3Fb");
  assert.equal(calls[1][0], "/notifications/notice%2Fa/read");
  assert.equal(calls[1][2], "PATCH");
  assert.equal(calls[2][0], "/notifications?limit=50&offset=50");
});
