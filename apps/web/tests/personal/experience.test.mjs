import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

// 브라우저·실제 계정 없이 계약 경계의 요청과 실패 처리를 확인한다.
function load(source, additions = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL(source, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    process: { env: {} },
    AbortController,
    setTimeout,
    clearTimeout,
    ...additions,
  });
  return exports;
}
const apiSource = "../../src/features/experience/api.ts";
const input = {
  id: "test-id",
  title: "경험",
  content: "직접 한 일",
  startYm: null,
  endYm: null,
  role: "개발 담당",
  action: "문제 원인 분석과 개선",
  result: "오류 감소",
  skills: [],
  revision: 0,
};

test("경험 입력의 공백·기간·기술 개수와 경계값을 검증한다", () => {
  const { experienceValidationError: validate } = load(
    "../../src/features/experience/validation.ts",
  );
  assert.equal(validate(input), "");
  assert.equal(validate({ ...input, role: "", action: "", result: "" }), "");
  assert.notEqual(validate({ ...input, title: " \n " }), "");
  assert.notEqual(validate({ ...input, startYm: "2026-10-01", endYm: "2026-09-01" }), "");
  assert.equal(validate({ ...input, startYm: "2026-10-15", endYm: "2026-10-27" }), "");
  assert.equal(validate({ ...input, startYm: "2026-10-27", endYm: "2026-10-27" }), "");
  assert.notEqual(validate({ ...input, startYm: "2026-10-27", endYm: "2026-10-15" }), "");
  assert.equal(
    validate({
      ...input,
      title: "가".repeat(300),
      skills: Array.from({ length: 30 }, (_, i) => String(i)),
    }),
    "",
  );
  assert.notEqual(
    validate({ ...input, skills: Array.from({ length: 31 }, (_, i) => String(i)) }),
    "",
  );
  assert.notEqual(validate({ ...input, skills: ["가".repeat(101)] }), "");
});

test("저장은 CSRF를 먼저 받고 세션·revision·원문을 유지한다", async () => {
  const calls = [];
  const { experienceApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        status: 200,
        json: async () =>
          calls.length === 1 ? { token: "test-csrf", headerName: "X-Test-CSRF" } : input,
      };
    },
  });
  await experienceApi.save(input, true);
  assert.ok(calls[0].url.endsWith("/auth/csrf"));
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].options.credentials, "include");
  assert.equal(calls[1].options.headers["X-Test-CSRF"], "test-csrf");
  assert.deepEqual(JSON.parse(calls[1].options.body), input);
});

test("수정 충돌은 서버 오류 코드를 보존한다", async () => {
  const { experienceApi } = load(apiSource, {
    fetch: async () => ({
      ok: false,
      status: 409,
      json: async () => ({ code: "EXPERIENCE_REVISION_CONFLICT", message: "다른 곳에서 수정됨" }),
    }),
  });
  await assert.rejects(
    experienceApi.get("test-id"),
    (error) => error.code === "EXPERIENCE_REVISION_CONFLICT" && error.status === 409,
  );
});

test("응답 지연은 요청을 취소하고 저장 여부 확인을 안내한다", async () => {
  let expire;
  let cleared = false;
  const { experienceApi } = load(apiSource, {
    setTimeout: (callback, duration) => {
      assert.equal(duration, 15000);
      expire = callback;
      return 1;
    },
    clearTimeout: () => {
      cleared = true;
    },
    fetch: (_url, options) =>
      new Promise((_resolve, reject) =>
        options.signal.addEventListener("abort", () => reject(new Error("aborted"))),
      ),
  });
  const pending = experienceApi.list();
  expire();
  await assert.rejects(
    pending,
    (error) => error.code === "REQUEST_TIMEOUT" && error.message.includes("저장 여부"),
  );
  assert.equal(cleared, true);
});

test("삭제 204 응답은 JSON 본문을 읽지 않는다", async () => {
  let count = 0;
  const { experienceApi } = load(apiSource, {
    fetch: async () =>
      ++count === 1
        ? { ok: true, status: 200, json: async () => ({ token: "test", headerName: "X-Test" }) }
        : {
            ok: true,
            status: 204,
            json: () => {
              throw new Error("본문 없음");
            },
          },
  });
  assert.equal(await experienceApi.remove("test-id", 0), undefined);
});
