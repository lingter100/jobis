// 저장·제출 요청이 막히는지 확인한다. 브라우저 없이 돈다: node --test experiments/one-shot-fill/tests/guard.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { decideRequest } from "../lib/guard.mjs";

const site = "https://apply.example.com";
const state = (extra = {}) => ({ siteOrigin: site, typing: null, plannedValues: ["홍길동", "한울대학교", "010-1234-5678"], ...extra });
const post = (body, url = `${site}/api`) => ({ method: "POST", url, body });

test("GET은 통과한다", () => {
  assert.equal(decideRequest({ method: "GET", url: `${site}/a`, body: "" }, state()), "get");
});

test("PUT·PATCH·DELETE는 막는다", () => {
  for (const method of ["PUT", "PATCH", "DELETE"]) {
    assert.equal(decideRequest({ method, url: `${site}/a`, body: "" }, state()), "block");
  }
});

test("넣을 값이 실린 POST는 저장으로 보고 막는다", () => {
  assert.equal(decideRequest(post('{"name":"홍길동"}'), state()), "block");
});

test("값이 URL 인코딩되어 실려도 막는다", () => {
  assert.equal(decideRequest(post(`name=${encodeURIComponent("홍길동")}`), state()), "block");
});

test("지금 넣는 검색어 하나만 실린 짧은 POST는 검색으로 통과한다", () => {
  assert.equal(decideRequest(post('["한울대학교"]'), state({ typing: "한울대학교" })), "search");
});

test("검색어와 함께 다른 칸의 값이 실리면 막는다", () => {
  assert.equal(decideRequest(post('{"q":"한울대학교","phone":"010-1234-5678"}'), state({ typing: "한울대학교" })), "block");
});

test("검색어가 실렸어도 본문이 길면 막는다", () => {
  assert.equal(decideRequest(post(`["한울대학교"]${" ".repeat(1600)}`), state({ typing: "한울대학교" })), "block");
});

test("값이 없는 짧은 조회는 같은 사이트일 때만 통과한다", () => {
  assert.equal(decideRequest(post('["","HIGH_SCHOOL"]'), state()), "lookup");
  assert.equal(decideRequest(post('["","HIGH_SCHOOL"]', "https://other.example.com/api"), state()), "block");
});

test("값이 없어도 본문이 길면 막는다", () => {
  assert.equal(decideRequest(post("x".repeat(301)), state()), "block");
});
