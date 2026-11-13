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
const passwordAccessSource = "../../src/features/account/password-access.ts";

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

test("이메일 인증·비밀번호 변경·탈퇴는 CSRF 보호된 실제 API를 호출한다", async () => {
  const calls = [];
  const { accountApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: "csrf-token", headerName: "X-XSRF-TOKEN" }),
        };
      }
      return { ok: true, status: 204, json: async () => ({}) };
    },
  });
  const signal = new AbortController().signal;

  await accountApi.confirmEmailVerification("one-time-token", signal);
  await accountApi.changePassword("old-password1!", "new-password2@", signal);
  await accountApi.withdraw({ password: "new-password2@", confirmation: "회원 탈퇴" }, signal);

  const writes = calls.filter((call) => !call.url.endsWith("/auth/csrf"));
  assert.match(writes[0].url, /email-verification\/confirm$/);
  assert.deepEqual(JSON.parse(writes[0].options.body), { token: "one-time-token" });
  assert.match(writes[1].url, /account\/password$/);
  assert.deepEqual(JSON.parse(writes[1].options.body), {
    currentPassword: "old-password1!",
    newPassword: "new-password2@",
  });
  assert.match(writes[2].url, /account\/withdrawal$/);
  assert.deepEqual(JSON.parse(writes[2].options.body), {
    password: "new-password2@",
    confirmation: "회원 탈퇴",
  });
  for (const write of writes) assert.equal(write.options.headers["X-XSRF-TOKEN"], "csrf-token");
});

test("이메일 인증 발송은 서버의 만료·재발송 가능 시각을 반환한다", async () => {
  const calls = [];
  const responseBody = {
    expiresAt: "2026-10-29T10:30:00Z",
    resendAvailableAt: "2026-10-29T10:01:00Z",
  };
  const { accountApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: "csrf-token", headerName: "X-XSRF-TOKEN" }),
        };
      }
      return { ok: true, status: 202, json: async () => responseBody };
    },
  });

  const result = await accountApi.requestEmailVerification(new AbortController().signal);

  assert.deepEqual(result, responseBody);
  assert.match(calls[1].url, /account\/email-verification$/);
  assert.equal(calls[1].options.headers["X-XSRF-TOKEN"], "csrf-token");
});

test("내 계정 화면은 실제 계정 상태와 후속 보안 경로를 사용한다", () => {
  const source = readFileSync(
    new URL("../../src/features/account/components/AccountSettings.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /profile\.emailVerified/);
  assert.match(source, /profile\.loginMethods/);
  assert.match(source, /hasGoogleLogin/);
  assert.match(source, /Jobis 로컬 비밀번호는 별도로 변경할 수 있습니다/);
  assert.match(source, /accountApi\.updateNickname/);
  assert.match(source, /loadFailure\?\.memberId === user\.id/);
  assert.match(source, /saveFeedback\?\.memberId === profile\.id/);
  assert.match(source, /profile\.id !== user\.id/);
  assert.match(source, /saveRequest\.current\.controller\.abort\(\)/);
  assert.match(source, /accountApi\.requestEmailVerification/);
  assert.match(source, /resendRemainingSeconds/);
  assert.match(source, /인증 메일 재발송/);
  assert.match(source, /재발송까지/);
  assert.match(source, /ROUTES\.accountPassword/);
  assert.match(source, /ROUTES\.accountWithdrawal/);
  assert.doesNotMatch(source, /탈퇴 기능 준비 중/);
  assert.doesNotMatch(source, /이메일 가입/);
});

test("이메일 인증 화면은 완료·만료·잘못됨·사용 완료 상태를 구분한다", () => {
  const source = readFileSync(
    new URL("../../src/features/account/components/EmailVerificationConfirm.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /EMAIL_VERIFICATION_TOKEN_EXPIRED/);
  assert.match(source, /INVALID_EMAIL_VERIFICATION_TOKEN/);
  assert.match(source, /EMAIL_VERIFICATION_TOKEN_ALREADY_USED/);
  assert.match(source, /인증 링크 만료/);
  assert.match(source, /잘못된 인증 링크/);
  assert.match(source, /이미 사용한 인증 링크/);
  assert.match(source, /await refresh\(\)/);
  assert.match(source, /내 계정에서 재발송/);
});

test("비밀번호와 탈퇴 화면은 실제 처리와 재인증 경계를 연결한다", () => {
  const password = readFileSync(
    new URL("../../src/features/account/components/PasswordChangeForm.tsx", import.meta.url),
    "utf8",
  );
  const withdrawal = readFileSync(
    new URL("../../src/features/account/components/WithdrawalForm.tsx", import.meta.url),
    "utf8",
  );
  assert.match(password, /accountApi\.changePassword/);
  assert.match(password, /accountApi\.profile/);
  assert.match(password, /resolvePasswordChangeAccess/);
  assert.match(password, /if \(access === "google-only"\)/);
  assert.match(password, /Google 로그인만 사용하므로 변경할 Jobis 비밀번호가 없습니다/);
  assert.match(password, /Jobis 로컬 비밀번호만 변경하며 Google 계정/);
  assert.match(password, /모든 로그인 세션/);
  assert.match(withdrawal, /accountApi\.withdraw/);
  assert.match(withdrawal, /GoogleSignInButton/);
  assert.match(withdrawal, /커뮤니티 글·댓글과 신고 기록/);
  assert.doesNotMatch(password, /다음 구현 단계/);
  assert.doesNotMatch(withdrawal, /다음 구현 단계/);
});

test("비밀번호 변경 접근 정책은 로컬·Google 연결 방식을 구분한다", () => {
  const { resolvePasswordChangeAccess } = load(passwordAccessSource);

  assert.equal(resolvePasswordChangeAccess(["LOCAL"]), "local-only");
  assert.equal(resolvePasswordChangeAccess(["GOOGLE"]), "google-only");
  assert.equal(resolvePasswordChangeAccess(["LOCAL", "GOOGLE"]), "linked");
  assert.equal(resolvePasswordChangeAccess([]), "unavailable");
});
