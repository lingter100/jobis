import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(new URL("../../src/features/home/postings.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports },
);
const now = Date.parse("2026-10-30T12:00:00+09:00");
const row = (id, extra = {}) => ({
  id,
  startAt: "2026-10-29T00:00:00+09:00",
  endAt: "2026-11-02T00:00:00+09:00",
  ...extra,
});
test("마감·잘못된 날짜·중복을 제외하고 원본 ID를 보존한다", () => {
  const result = exports.homePostings(
    [
      row("live"),
      row("live"),
      row("closed", { endAt: "2026-10-20" }),
      row("invalid", { endAt: "invalid" }),
    ],
    now,
  );
  assert.equal(result.available.length, 1);
  assert.equal(result.latest[0].id, "live");
});
test("수시 공고와 접수 예정 공고는 마감 임박 목록에 섞지 않는다", () => {
  const result = exports.homePostings(
    [
      row("rolling", { isRolling: true, endAt: "2026-10-01" }),
      row("future", { startAt: "2026-11-01" }),
      row("later"),
      row("soon", { endAt: "2026-10-31" }),
    ],
    now,
  );
  assert.equal(result.available.length, 4);
  assert.equal(result.latest[0].id, "future");
  assert.equal(result.closing.map((x) => x.id).join(","), "soon,later");
});
test("실제 빈 응답은 데모 데이터 없이 비어 있다", () => {
  const result = exports.homePostings([], now);
  assert.equal(result.latest.length, 0);
  assert.equal(result.closing.length, 0);
});
