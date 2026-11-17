import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(storage) {
  const exports = {};
  const source = readFileSync(
    new URL("../../src/features/auth/return-path.ts", import.meta.url),
    "utf8",
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports, URLSearchParams, window: { sessionStorage: storage } },
  );
  return exports;
}

function memory() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

test("사이트 안의 주소만 돌아갈 곳으로 받는다", () => {
  const { safeReturnPath } = load(memory());
  assert.equal(safeReturnPath("/jobs/view/?id=a-1"), "/jobs/view/?id=a-1");
  for (const value of [null, "", "https://evil.example", "//evil.example", "/\\evil", "jobs"]) {
    assert.equal(safeReturnPath(value), null);
  }
  for (const value of ["/auth", "/auth/", "/auth/?x=1", "/auth/find-email/"]) {
    assert.equal(safeReturnPath(value), null);
  }
  assert.equal(safeReturnPath("/authors/"), "/authors/");
});

test("기억한 화면은 한 번 쓰면 지운다", () => {
  const { rememberReturnPath, takeReturnPath } = load(memory());
  rememberReturnPath("/calendar/");
  rememberReturnPath("/auth/");
  assert.equal(takeReturnPath(""), "/calendar/");
  assert.equal(takeReturnPath(""), null);
});

test("주소의 returnTo가 기억한 화면보다 먼저다", () => {
  const { rememberReturnPath, takeReturnPath } = load(memory());
  rememberReturnPath("/calendar/");
  assert.equal(takeReturnPath("?returnTo=%2Fjobs%2F%3Fpage%3D3"), "/jobs/?page=3");
  rememberReturnPath("/calendar/");
  assert.equal(takeReturnPath("?returnTo=https%3A%2F%2Fevil.example"), "/calendar/");
});

test("저장소를 쓸 수 없어도 멈추지 않는다", () => {
  const broken = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    removeItem() {},
  };
  const { rememberReturnPath, takeReturnPath } = load(broken);
  rememberReturnPath("/calendar/");
  assert.equal(takeReturnPath(""), null);
});
