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
    ...additions,
  });
  return exports;
}

test("아이디 찾기는 CSRF 보호된 공개 API로 이름·휴대폰 번호를 보낸다", async () => {
  const calls = [];
  const { authApi } = load("../../src/features/auth/api.ts", {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: "csrf-token", headerName: "X-XSRF-TOKEN" }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          accounts: [{ maskedEmail: "us**@example.com", loginMethods: ["LOCAL"] }],
        }),
      };
    },
  });

  const result = await authApi.findEmail("홍길동", "010-1234-5678");

  const write = calls.find((call) => !call.url.endsWith("/auth/csrf"));
  assert.match(write.url, /\/auth\/find-email$/);
  assert.equal(write.options.method, "POST");
  assert.deepEqual(JSON.parse(write.options.body), {
    realName: "홍길동",
    phoneNumber: "010-1234-5678",
  });
  assert.equal(write.options.headers["X-XSRF-TOKEN"], "csrf-token");
  assert.equal(result.accounts[0].maskedEmail, "us**@example.com");
});

test("로그인 화면은 아이디 찾기로 가고, 가입 화면은 이름·휴대폰 번호와 수집 항목을 보여 준다", () => {
  const authForm = readFileSync(
    new URL("../../src/features/auth/components/AuthForm.tsx", import.meta.url),
    "utf8",
  );
  const findForm = readFileSync(
    new URL("../../src/features/auth/components/FindEmailForm.tsx", import.meta.url),
    "utf8",
  );

  assert.match(authForm, /ROUTES\.findEmail/);
  assert.match(authForm, /<IdentityFields \/>/);
  assert.match(authForm, /수집 항목: 이메일, 닉네임, 이름, 휴대폰 번호/);
  assert.match(findForm, /authApi\.findEmail/);
  assert.match(findForm, /maskedEmail/);
  assert.match(findForm, /계정을 찾지 못했습니다/);
  // 문의는 로그인해야 쓸 수 있으므로, 로그인하지 못하는 사람에게 문의를 안내하지 않는다 (S15P31B103-318).
  assert.doesNotMatch(findForm, /고객센터로 문의/);
  assert.match(findForm, /ROUTES\.support\("faq"\)/);
});
