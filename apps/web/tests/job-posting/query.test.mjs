import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
function load(name) {
  const exports = {};
  const source = readFileSync(
    new URL(`../../src/features/job-posting/${name}.ts`, import.meta.url),
    "utf8",
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      exports,
      URL,
      URLSearchParams,
      require: (id) => {
        if (id === "./constants") return load("constants");
        throw new Error(`Unexpected import: ${id}`);
      },
    },
  );
  return exports;
}
const {
  parsePostingQuery: parse,
  postingSearchHref: href,
  postingReturnHref: back,
} = load("query");
const defaults = () => parse(new URLSearchParams());
test("검색어·필터·정렬·페이지를 주소로 보존하고 복원한다", () => {
  const params = new URLSearchParams({
    q: "C++ & SQL",
    category: "IT·인터넷",
    companyType: "대기업",
    employmentType: "신입",
    closed: "1",
    sort: "deadline",
    page: "2",
  });
  const state = parse(params);
  assert.deepEqual(parse(new URL(href(state), "https://jobis.invalid").searchParams), state);
  assert.equal(state.keyword, "C++ & SQL");
  assert.equal(state.page, 2);
  assert.equal(state.filters.excludeClosed, false);
});
test("새 검색어를 제출해도 선택한 필터와 정렬을 잃지 않는다", () => {
  const before = parse(
    new URLSearchParams({
      category: "IT·인터넷",
      employmentType: "신입",
      sort: "company",
      page: "3",
    }),
  );
  const after = parse(
    new URL(href({ ...before, keyword: "개발", page: 1 }), "https://jobis.invalid").searchParams,
  );
  assert.deepEqual(after.filters, before.filters);
  assert.equal(after.sort, "company");
  assert.equal(after.keyword, "개발");
  assert.equal(after.page, 1);
});
test("기본 주소는 불필요한 조건을 붙이지 않는다", () => {
  assert.equal(href(defaults()), "/jobs/");
});
test("알 수 없는 필터와 잘못된 페이지를 안전하게 기본값으로 처리한다", () => {
  for (const page of ["0", "-1", "2.5", "NaN", "Infinity", "100001", "1e9"]) {
    assert.equal(parse(new URLSearchParams({ page })).page, 1);
  }
  const state = parse(
    new URLSearchParams({
      category: "unknown",
      companyType: "unknown",
      employmentType: "unknown",
      sort: "unknown",
    }),
  );
  assert.deepEqual(state, defaults());
});
test("상세 복귀는 공고 목록 내부 주소만 허용한다", () => {
  for (const value of [
    null,
    "https://evil.example/jobs/",
    "//evil.example/jobs/",
    "javascript:alert(1)",
    "/auth/",
    "/jobs/../auth/",
    "/\\evil.example/jobs/",
  ]) {
    assert.equal(back(value), "/jobs/");
  }
  assert.equal(
    back("/jobs/?q=LG&page=2&sort=deadline&ignored=1#unknown"),
    "/jobs/?q=LG&sort=deadline&page=2",
  );
});
test("빈 검색어를 정리하고 검색어 길이를 제한한다", () => {
  assert.equal(parse(new URLSearchParams({ q: "   " })).keyword, "");
  assert.equal(parse(new URLSearchParams({ q: "가".repeat(101) })).keyword.length, 100);
});
