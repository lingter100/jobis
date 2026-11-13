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
    AbortController,
    AbortSignal,
    Error,
    setTimeout,
    clearTimeout,
    process: { env: {} },
    ...additions,
  });
  return exports;
}
const { DraftSession } = load("../../src/features/cover-letter/draft-session.ts");
const initial = {
  id: "draft-id",
  title: "제목",
  jobPostingId: null,
  positionId: null,
  items: [{ id: "answer-id", question: "문항", answer: "", maxLength: 0 }],
};
const changed = (answer) => ({ ...initial, items: [{ ...initial.items[0], answer }] });
const stored = (draft, revision = 0) => ({
  ...draft,
  ownerId: "1",
  revision,
  createdAt: "2026-10-31T00:00:00Z",
  updatedAt: "2026-10-31T01:00:00Z",
});
function deferred() {
  let resolve, reject;
  const promise = new Promise((r, j) => {
    resolve = r;
    reject = j;
  });
  return { promise, resolve, reject };
}

test("저장 도중 계속 입력한 원문을 늦은 응답이 덮어쓰지 않는다", async () => {
  const pending = deferred();
  const calls = [];
  const session = new DraftSession("1", initial, false, {
    save: (body, exists) => {
      calls.push({ body, exists });
      return pending.promise;
    },
  });
  const first = changed("  가나다\r\n😀  ");
  const second = changed("새로 쓴 원문");
  session.change(first);
  const saving = session.save();
  session.change(second);
  await session.save();
  assert.equal(calls.length, 1);
  pending.resolve(stored(first));
  await saving;
  assert.equal(session.getSnapshot().draft.items[0].answer, "새로 쓴 원문");
  assert.equal(session.getSnapshot().dirty, true);
  assert.equal(session.getSnapshot().exists, true);
  assert.equal(calls[0].body.expectedOwnerId, "1");
  assert.equal(calls[0].body.items[0].answer, "  가나다\r\n😀  ");
});

test("저장 실패는 성공 시각을 만들지 않고 작성 내용을 보존한다", async () => {
  const session = new DraftSession("1", initial, false, {
    save: async () => {
      throw new Error("409 수정 충돌");
    },
  });
  session.change(changed("화면 원문"));
  await session.save();
  assert.equal(session.getSnapshot().savedAt, null);
  assert.equal(session.getSnapshot().dirty, true);
  assert.equal(session.getSnapshot().draft.items[0].answer, "화면 원문");
  assert.match(session.getSnapshot().error, /409/);
});

test("조회 실패한 저장 문서를 빈 초안으로 덮어쓰지 않는다", async () => {
  let saves = 0;
  const session = new DraftSession("1", initial, true, {
    get: async () => {
      throw new Error("조회 실패");
    },
    save: async () => {
      saves++;
    },
  });
  await session.load();
  session.change(changed("빈 화면 수정"));
  await session.save();
  assert.equal(saves, 0);
  assert.equal(session.getSnapshot().dirty, false);
});

test("계정 전환 후 도착한 응답과 다른 회원 원문을 반영하지 않는다", async () => {
  const pending = deferred();
  const session = new DraftSession("1", initial, true, { get: () => pending.promise });
  const loading = session.load();
  session.dispose();
  pending.resolve(stored(changed("다른 계정 자료")));
  await loading;
  assert.equal(session.getSnapshot().draft.items[0].answer, "");
  const other = new DraftSession("1", initial, true, {
    get: async () => ({ ...stored(changed("숨길 원문")), ownerId: "2" }),
  });
  await other.load();
  assert.equal(other.getSnapshot().draft.items[0].answer, "");
  assert.match(other.getSnapshot().error, /계정/);
});

test("조회한 revision으로 수정하고 서버가 원문을 바꾸면 성공으로 표시하지 않는다", async () => {
  let input;
  const session = new DraftSession("1", initial, true, {
    get: async () => stored(initial, 7),
    save: async (body) => {
      input = body;
      return stored(changed("잘린 원문"), 8);
    },
  });
  await session.load();
  session.change(changed("  원문  "));
  await session.save();
  assert.equal(input.revision, 7);
  assert.equal(session.getSnapshot().revision, 7);
  assert.equal(session.getSnapshot().dirty, true);
  assert.match(session.getSnapshot().error, /원문이 다릅니다/);
});

test("초안이 변경되지 않았으면 새 문서를 만들지 않는다", async () => {
  let calls = 0;
  const session = new DraftSession("1", initial, false, {
    save: async () => {
      calls++;
    },
  });
  await session.save();
  session.change(changed("입력"));
  session.change(initial);
  await session.save();
  assert.equal(calls, 0);
});

test("개인 자료 쓰기는 CSRF·취소 신호·정확한 JSON 본문을 유지한다", async () => {
  const calls = [];
  const { personalRequest } = load("../../src/features/personal-api.ts", {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () => (calls.length === 1 ? { token: "test", headerName: "X-Test" } : {}),
      };
    },
  });
  const input = { ...changed("  공백\r\n😀  "), expectedOwnerId: "1", revision: 4 };
  await personalRequest("/cover-letters/draft-id", new AbortController().signal, "PATCH", input);
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-Test"], "test");
  assert.deepEqual(JSON.parse(calls[1].options.body), input);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(personalRequest("/cover-letters", aborted.signal, "POST", input));
  assert.equal(calls.length, 2);
});
