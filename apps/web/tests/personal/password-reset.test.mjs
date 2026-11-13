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

const apiSource = "../../src/features/auth/api.ts";

test("비밀번호 재설정 요청과 완료는 CSRF 보호된 공개 API를 호출한다", async () => {
  const calls = [];
  const { authApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: "csrf-token", headerName: "X-XSRF-TOKEN" }),
        };
      }
      if (url.endsWith("/password-reset/request")) {
        return { ok: true, status: 202, json: async () => ({ message: "accepted" }) };
      }
      return { ok: true, status: 204, json: async () => ({}) };
    },
  });

  await authApi.requestPasswordReset("member@example.com");
  await authApi.completePasswordReset("one-time-token", "new-password2@");

  const writes = calls.filter((call) => !call.url.endsWith("/auth/csrf"));
  assert.match(writes[0].url, /password-reset\/request$/);
  assert.deepEqual(JSON.parse(writes[0].options.body), { email: "member@example.com" });
  assert.match(writes[1].url, /password-reset\/confirm$/);
  assert.deepEqual(JSON.parse(writes[1].options.body), {
    token: "one-time-token",
    newPassword: "new-password2@",
  });
  for (const write of writes) assert.equal(write.options.headers["X-XSRF-TOKEN"], "csrf-token");
});

test("로그인 화면과 재설정 화면은 찾기 진입·동일 안내·결과 상태를 제공한다", () => {
  const authForm = readFileSync(
    new URL("../../src/features/auth/components/AuthForm.tsx", import.meta.url),
    "utf8",
  );
  const requestForm = readFileSync(
    new URL("../../src/features/auth/components/PasswordResetRequestForm.tsx", import.meta.url),
    "utf8",
  );
  const resetForm = readFileSync(
    new URL("../../src/features/auth/components/PasswordResetForm.tsx", import.meta.url),
    "utf8",
  );

  assert.match(authForm, /비밀번호 찾기/);
  assert.match(authForm, /ROUTES\.forgotPassword/);
  assert.match(requestForm, /Google 로그인만 사용하는 계정이어도/);
  assert.match(requestForm, /authApi\.requestPasswordReset/);
  assert.match(resetForm, /passwordConfirmation/);
  assert.match(resetForm, /PASSWORD_RESET_TOKEN_EXPIRED/);
  assert.match(resetForm, /INVALID_PASSWORD_RESET_TOKEN/);
  assert.match(resetForm, /비밀번호 재설정 완료/);
  assert.match(resetForm, /재설정 링크 만료/);
  assert.match(resetForm, /잘못된 재설정 링크/);
  assert.match(resetForm, /ROUTES\.auth/);
});
