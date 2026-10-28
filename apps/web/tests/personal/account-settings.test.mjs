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
    AbortController,
    ...additions,
  });
  return exports;
}

const apiSource = "../../src/features/account/api.ts";

test("계정 조회는 세션과 캐시 방지를 사용한다", async () => {
  const calls = [];
  const profile = {
    id: 1,
    email: "member@example.com",
    nickname: "회원닉네임",
    emailVerified: false,
    loginMethods: ["LOCAL"],
  };
  const { accountApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, json: async () => profile };
    },
  });

  const result = await accountApi.profile(new AbortController().signal);

  assert.equal(result.email, "member@example.com");
  assert.match(calls[0].url, /api\/v1\/account$/);
  assert.equal(calls[0].options.credentials, "include");
  assert.equal(calls[0].options.cache, "no-store");
});

test("닉네임 변경은 CSRF 보호된 PATCH로 회원 ID 없이 전송한다", async () => {
  const calls = [];
  const { accountApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (calls.length === 1) {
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
          id: 1,
          email: "member@example.com",
          nickname: "새닉네임",
          emailVerified: false,
          loginMethods: ["LOCAL"],
        }),
      };
    },
  });

  await accountApi.updateNickname("새닉네임", new AbortController().signal);

  assert.match(calls[0].url, /auth\/csrf$/);
  assert.equal(calls[1].options.method, "PATCH");
  assert.equal(calls[1].options.headers["X-XSRF-TOKEN"], "csrf-token");
  assert.deepEqual(JSON.parse(calls[1].options.body), { nickname: "새닉네임" });
  assert.equal(calls[1].options.body.includes("memberId"), false);
});

test("계정 API 오류 코드와 메시지를 보존한다", async () => {
  const { accountApi } = load(apiSource, {
    fetch: async () => ({
      ok: false,
      status: 409,
      json: async () => ({
        code: "NICKNAME_ALREADY_EXISTS",
        message: "이미 사용 중인 닉네임입니다.",
      }),
    }),
  });

  await assert.rejects(
    accountApi.profile(new AbortController().signal),
    (error) =>
      error.status === 409 &&
      error.code === "NICKNAME_ALREADY_EXISTS" &&
      error.message === "이미 사용 중인 닉네임입니다.",
  );
});

test("내 계정 화면은 실제 계정 상태와 후속 보안 경로를 사용한다", () => {
  const source = readFileSync(
    new URL("../../src/features/account/components/AccountSettings.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /profile\.emailVerified/);
  assert.match(source, /profile\.loginMethods/);
  assert.match(source, /accountApi\.updateNickname/);
  assert.match(source, /loadFailure\?\.memberId === user\.id/);
  assert.match(source, /saveFeedback\?\.memberId === profile\.id/);
  assert.match(source, /profile\.id !== user\.id/);
  assert.match(source, /saveRequest\.current\.controller\.abort\(\)/);
  assert.match(source, /ROUTES\.accountPassword/);
  assert.match(source, /ROUTES\.accountWithdrawal/);
  assert.doesNotMatch(source, /탈퇴 기능 준비 중/);
  assert.doesNotMatch(source, /이메일 가입/);
});

test("비밀번호와 탈퇴 진입 화면은 실제 처리가 아직 아님을 명시한다", () => {
  const password = readFileSync(
    new URL("../../src/app/(site)/account/password/page.tsx", import.meta.url),
    "utf8",
  );
  const withdrawal = readFileSync(
    new URL("../../src/app/(site)/account/withdrawal/page.tsx", import.meta.url),
    "utf8",
  );
  assert.match(password, /실제 비밀번호 변경/);
  assert.match(withdrawal, /실제 탈퇴 요청/);
});
