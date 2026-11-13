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

test("회원가입 이메일 인증 요청·확인·가입은 CSRF 보호된 공개 API를 사용한다", async () => {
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
      if (url.endsWith("/email-verification/request")) {
        return {
          ok: true,
          status: 202,
          json: async () => ({
            expiresAt: "2026-11-02T01:30:00Z",
            resendAvailableAt: "2026-11-02T01:01:00Z",
          }),
        };
      }
      if (url.endsWith("/email-verification/confirm")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ email: "member@example.com" }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 1,
          email: "member@example.com",
          nickname: "인증회원",
          role: "USER",
          passwordChangeRequired: false,
        }),
      };
    },
  });

  await authApi.requestSignupEmailVerification("member@example.com");
  await authApi.confirmSignupEmailVerification("signup-token");
  await authApi.signup({
    email: "member@example.com",
    password: "safe-password1!",
    nickname: "인증회원",
    termsAgreed: true,
    privacyAgreed: true,
    emailVerificationToken: "signup-token",
  });

  const writes = calls.filter((call) => !call.url.endsWith("/auth/csrf"));
  assert.match(writes[0].url, /signup\/email-verification\/request$/);
  assert.deepEqual(JSON.parse(writes[0].options.body), { email: "member@example.com" });
  assert.match(writes[1].url, /signup\/email-verification\/confirm$/);
  assert.deepEqual(JSON.parse(writes[1].options.body), { token: "signup-token" });
  assert.match(writes[2].url, /auth\/signup$/);
  assert.equal(JSON.parse(writes[2].options.body).emailVerificationToken, "signup-token");
  for (const write of writes) assert.equal(write.options.headers["X-XSRF-TOKEN"], "csrf-token");
});

test("CSRF 토큰이 거부되면 토큰을 새로 받아 한 번만 다시 보낸다", async () => {
  const calls = [];
  let confirmAttempts = 0;
  const { authApi } = load(apiSource, {
    fetch: async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/csrf")) {
        const issued = calls.filter((call) => call.url.endsWith("/auth/csrf")).length;
        return {
          ok: true,
          status: 200,
          json: async () => ({ token: `csrf-${issued}`, headerName: "X-XSRF-TOKEN" }),
        };
      }
      confirmAttempts += 1;
      if (url.endsWith("/email-verification/confirm") && confirmAttempts === 1) {
        return {
          ok: false,
          status: 403,
          json: async () => ({ code: "ACCESS_DENIED", message: "접근 권한이 없습니다." }),
        };
      }
      if (url.endsWith("/auth/login")) {
        return {
          ok: false,
          status: 403,
          json: async () => ({ code: "ACCESS_DENIED", message: "접근 권한이 없습니다." }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ email: "member@example.com" }) };
    },
  });

  const confirmed = await authApi.confirmSignupEmailVerification("signup-token");
  assert.equal(confirmed.email, "member@example.com");
  const confirms = calls.filter((call) => call.url.endsWith("/email-verification/confirm"));
  assert.deepEqual(
    confirms.map((call) => call.options.headers["X-XSRF-TOKEN"]),
    ["csrf-1", "csrf-2"],
  );

  // 계속 거부되면 두 번째 응답을 그대로 알린다. 끝없이 다시 보내지 않는다.
  await assert.rejects(
    authApi.login({ email: "member@example.com", password: "safe-password1!" }),
    (error) => error.code === "ACCESS_DENIED" && error.status === 403,
  );
  assert.equal(calls.filter((call) => call.url.endsWith("/auth/login")).length, 2);
});

test("회원가입 화면은 이메일·약관 단계와 나머지 정보 단계로 나뉜다", () => {
  const source = readFileSync(
    new URL("../../src/features/auth/components/AuthForm.tsx", import.meta.url),
    "utf8",
  );

  assert.match(source, /emailVerificationToken/);
  assert.match(source, /authApi\.requestSignupEmailVerification/);
  assert.match(source, /authApi\.confirmSignupEmailVerification/);
  assert.match(source, /type SignupStep = "email" \| "details"/);
  // 첫 단계의 제출은 가입이 아니라 인증 메일 요청이다.
  assert.match(source, /mode === "signup" && signupStep === "email"/);
  assert.match(source, /인증 메일 보내기/);
  // 나머지 정보는 인증 링크를 연 뒤(또는 인증이 필수가 아닐 때)에만 받는다.
  assert.match(source, /signupDetailsStep && <IdentityFields \/>/);
  assert.match(source, /result\.verificationRequired === false/);
  assert.match(source, /이메일 인증 완료/);
  // 약관 동의는 첫 단계에서 받고, 동의 기록이 없는 브라우저에서는 둘째 단계에서 다시 받는다.
  assert.match(source, /signupEmailStep \|\| \(signupDetailsStep && !signupConsentGiven\)/);
  assert.match(source, /termsAgreed: signupConsentGiven \|\| form\.get\("termsAgreed"\) === "on"/);
});
