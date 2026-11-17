import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const exports = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../../src/features/application-status/progress.ts", import.meta.url),
      "utf8",
    ),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText,
  { exports },
);
const { progressState, progressStateOf, progressReview } = exports;

const missing = (count) =>
  Array.from({ length: count }, (_, index) => ({
    elementRef: `e${index}`,
    label: `항목 ${index + 1} *`,
    kind: "field",
  }));
const job = (extra = {}, completion = {}) => ({
  id: "a",
  ownerId: "1",
  postingId: "p",
  positionId: "j",
  state: "needs_review",
  result: {
    completion: { schemaVersion: "generic-completion.v1", missingRequired: [], ...completion },
  },
  ...extra,
});

test("남은 필수 칸이 없으면 제출만 남은 것으로 표시한다", () => {
  for (const errorCode of [undefined, null, "WEB_ACTION_READBACK_REQUIRED"]) {
    const state = progressState(job({ errorCode }));
    assert.equal(state.label, "입력 끝 · 제출만 남음");
    assert.equal(state.ring, "done");
    assert.match(state.note, /직접 제출.*지원 완료로 표시/);
  }
});

test("필수 칸이 다 찼어도 다른 문제가 남아 있으면 제출을 권하지 않는다", () => {
  const blocked = job({ errorCode: "WEB_ACTION_READBACK_REQUIRED" }, { blocked: true });
  assert.equal(progressReview(blocked), null);
  assert.equal(progressState(blocked).label, "확인 필요");
  assert.equal(progressState(job({}, { blocked: false })).label, "입력 끝 · 제출만 남음");
});

test("남은 필수 칸은 개수와 이름을 10개까지 보여 주고 끝의 별표를 뗀다", () => {
  const two = job({ errorCode: "WEB_ACTION_READBACK_REQUIRED" }, { missingRequired: missing(2) });
  assert.equal(progressState(two).label, "입력 끝 · 남은 칸 2개");
  assert.equal(progressState(two).ring, "warn");
  assert.deepEqual([...progressReview(two).names], ["항목 1", "항목 2"]);
  assert.equal(progressReview(two).more, 0);

  const many = progressReview(job({}, { missingRequired: missing(13) }));
  assert.equal(many.count, 13);
  assert.equal(many.names.length, 10);
  assert.equal(many.more, 3);

  const unnamed = job({}, { missingRequired: [{ elementRef: "e", label: " * ", kind: "file" }] });
  assert.deepEqual([...progressReview(unnamed).names], ["이름 없는 항목"]);
});

test("PC_ 오류는 completion과 무관하게 중단으로 표시한다", () => {
  for (const errorCode of [
    "PC_INPUT_ACTION_UNCONFIRMED",
    "PC_INPUT_INTERRUPTED",
    "PC_INPUT_WAIT_TIMEOUT",
  ]) {
    assert.equal(progressState(job({ errorCode })).label, "중단됨");
    assert.equal(progressState(job({ errorCode, result: null })).ring, "warn");
  }
});

test("판단할 수 없는 경우와 다른 상태는 기존 문구를 유지한다", () => {
  const fallback = [
    job({ result: null }),
    job({ result: { latestResultAccepted: false, ...job().result } }),
    job({}, { schemaVersion: "other" }),
    job({}, { missingRequired: undefined }),
    job({ errorCode: "SERVER_UNKNOWN" }),
  ];
  for (const item of fallback) {
    assert.equal(progressReview(item), null);
    assert.equal(progressState(item).label, "확인 필요");
  }
  assert.equal(progressState(job({ state: "applying" })).label, "입력 중");
  assert.equal(progressState(job({ state: "input_verified" })).label, "입력 확인함");
  assert.equal(progressState(job({ state: "unknown" })).label, "상태 확인 필요");
  // 회차 표시는 상태 값만 보므로 completion이 있어도 바뀌지 않는다.
  assert.equal(progressStateOf("needs_review").label, "확인 필요");
});
