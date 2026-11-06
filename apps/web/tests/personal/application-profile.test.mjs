import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
function load(file, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      readFileSync(
        new URL(`../../src/features/application-profile/${file}.ts`, import.meta.url),
        "utf8",
      ),
      {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
      },
    ).outputText,
    { exports, AbortController, Error, require: (name) => dependencies[name] ?? {} },
  );
  return exports;
}
const api = load("api"),
  { ProfileSession } = load("profile-session", { "./api": api });
const row = {
  id: "row-1",
  kind: "EMPLOYMENT",
  title: "경력1",
  values: { company: "  원문 😀  ", duties: "앞\n뒤" },
};
const saved = { ownerId: "1", revision: 1, rows: [row], updatedAt: "2026-10-31T00:00:00Z" };
const updatedRows = [{ ...row, values: { ...row.values, company: "작성 중" } }];
test("저장 응답 대기 중 중복 저장과 수정이 들어와도 원문 1회를 유지한다", async () => {
  const wait = Promise.withResolvers();
  let calls = 0;
  const session = new ProfileSession("1", {
    get: async () => saved,
    save: async (input) => {
      calls++;
      assert.equal(input.rows[0].values.company, "작성 중");
      return wait.promise;
    },
  });
  await session.load();
  session.change(updatedRows);
  const pending = session.save();
  session.change([]);
  await session.save();
  wait.resolve({ ...saved, revision: 2, rows: updatedRows });
  await pending;
  assert.equal(calls, 1);
  assert.equal(session.getSnapshot().rows[0].values.company, "작성 중");
  assert.equal(session.getSnapshot().dirty, false);
});
test("충돌 후 다시 조회해도 작성 원문을 보존하고 명시 검토 전에는 덮어쓰지 않는다", async () => {
  let current = saved,
    writes = 0;
  const session = new ProfileSession("1", {
    get: async () => current,
    save: async () => {
      writes++;
      throw new Error("다른 창에서 변경");
    },
  });
  await session.load();
  session.change(updatedRows);
  await session.save();
  assert.match(session.getSnapshot().error, /다른 창/);
  current = { ...saved, revision: 3, rows: [{ ...row, title: "다른 창 저장" }] };
  await session.load();
  await session.save();
  assert.equal(writes, 1);
  assert.equal(session.getSnapshot().rows[0].values.company, "작성 중");
  assert.equal(session.getSnapshot().latest.revision, 3);
  session.keepDraftAfterReview();
  assert.equal(session.getSnapshot().revision, 3);
  assert.equal(session.getSnapshot().dirty, true);
  await session.load();
  session.acceptLatest();
  assert.equal(session.getSnapshot().rows[0].title, "다른 창 저장");
  assert.equal(session.getSnapshot().dirty, false);
});
test("조회 실패나 다른 회원 응답에서는 빈 이력을 저장하지 않는다", async () => {
  let writes = 0;
  for (const get of [
    async () => {
      throw new Error("네트워크");
    },
    async () => ({ ...saved, ownerId: "2" }),
  ]) {
    const session = new ProfileSession("1", {
      get,
      save: async () => {
        writes++;
        return saved;
      },
    });
    await session.load();
    session.change(updatedRows);
    await session.save();
    assert.equal(session.getSnapshot().loaded, false);
  }
  assert.equal(writes, 0);
});
test("계정 수명이 끝난 응답은 폐기하고 Strict Mode 재진입은 다시 조회한다", async () => {
  const first = Promise.withResolvers();
  let reads = 0;
  const session = new ProfileSession("1", {
    get: async () => (++reads === 1 ? first.promise : saved),
  });
  const pending = session.load();
  session.dispose();
  session.activate();
  await session.load();
  first.resolve({ ...saved, rows: [{ ...row, title: "이전 응답" }] });
  await pending;
  assert.equal(session.getSnapshot().rows[0].title, "경력1");
  assert.equal(session.getSnapshot().busy, false);
});
test("원문을 바꾼 저장 응답을 성공으로 표시하지 않는다", async () => {
  const session = new ProfileSession("1", {
    get: async () => saved,
    save: async () => ({ ...saved, rows: [] }),
  });
  await session.load();
  session.change(updatedRows);
  await session.save();
  assert.match(session.getSnapshot().error, /원문과 다릅니다/);
  assert.equal(session.getSnapshot().rows[0].values.company, "작성 중");
  assert.equal(session.getSnapshot().dirty, true);
});
