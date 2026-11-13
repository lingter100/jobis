import assert from "node:assert/strict";
import test from "node:test";

import {
  GoogleOAuthFailure,
  createGoogleOAuthController,
  validateIdTokenBinding,
} from "./google-oauth.mjs";

const CLIENT_ID = "1234567890-desktop.apps.googleusercontent.com";
const CLIENT_SECRET = "desktop-client-secret";

function token(claims) {
  const header = Buffer.from(JSON.stringify({ alg: "RS256" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${payload}.signature`;
}

async function until(getValue) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = getValue();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("TEST_TIMEOUT");
}

test("system browser, loopback, state and PKCE complete a desktop Google login", async () => {
  let authorizationUrl;
  let exchangedBody;
  const controller = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async (url) => {
      authorizationUrl = url;
    },
    fetchImpl: async (_url, options) => {
      exchangedBody = new URLSearchParams(options.body);
      const nonce = new URL(authorizationUrl).searchParams.get("nonce");
      return new Response(
        JSON.stringify({
          id_token: token({
            iss: "https://accounts.google.com",
            aud: CLIENT_ID,
            nonce,
            exp: Math.floor(Date.now() / 1000) + 300,
          }),
          access_token: "discarded",
          refresh_token: "discarded",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const result = controller.start();
  const opened = new URL(await until(() => authorizationUrl));
  assert.equal(opened.origin + opened.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(opened.searchParams.get("response_type"), "code");
  assert.equal(opened.searchParams.get("scope"), "openid email profile");
  assert.equal(opened.searchParams.get("code_challenge_method"), "S256");
  assert.ok(opened.searchParams.get("code_challenge"));

  const redirectUri = opened.searchParams.get("redirect_uri");
  const callback = new URL(redirectUri);
  callback.searchParams.set("code", "authorization-code");
  callback.searchParams.set("state", opened.searchParams.get("state"));
  const browserResponse = await fetch(callback);
  assert.equal(browserResponse.status, 200);
  assert.match(await browserResponse.text(), /Google 로그인이 완료되었습니다/);

  const credential = await result;
  assert.equal(credential.split(".").length, 3);
  assert.equal(exchangedBody.get("client_id"), CLIENT_ID);
  assert.equal(exchangedBody.get("client_secret"), CLIENT_SECRET);
  assert.equal(exchangedBody.get("code"), "authorization-code");
  assert.equal(exchangedBody.get("redirect_uri"), redirectUri);
  assert.ok(exchangedBody.get("code_verifier").length >= 43);
  assert.equal(controller.isPending(), false);
});

test("a wrong callback state is rejected without consuming the valid login", async () => {
  let authorizationUrl;
  const controller = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async (url) => {
      authorizationUrl = url;
    },
    fetchImpl: async () => {
      const nonce = new URL(authorizationUrl).searchParams.get("nonce");
      return new Response(
        JSON.stringify({
          id_token: token({
            iss: "accounts.google.com",
            aud: [CLIENT_ID],
            nonce,
            exp: Math.floor(Date.now() / 1000) + 300,
          }),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });

  const result = controller.start();
  const opened = new URL(await until(() => authorizationUrl));
  const callback = new URL(opened.searchParams.get("redirect_uri"));
  callback.searchParams.set("code", "authorization-code");
  callback.searchParams.set("state", "wrong-state");
  assert.equal((await fetch(callback)).status, 400);
  assert.equal(controller.isPending(), true);

  callback.searchParams.set("state", opened.searchParams.get("state"));
  assert.equal((await fetch(callback)).status, 200);
  await result;
});

test("cancel and timeout close pending desktop login attempts", async () => {
  let opened = false;
  const cancelled = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async () => {
      opened = true;
    },
  });
  const cancelResult = cancelled.start();
  await until(() => opened);
  assert.equal(cancelled.cancel(), true);
  await assert.rejects(cancelResult, { code: "DESKTOP_GOOGLE_OAUTH_CANCELLED" });
  assert.equal(cancelled.cancel(), false);

  const timedOut = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async () => {},
    timeoutMs: 10,
  });
  await assert.rejects(timedOut.start(), { code: "DESKTOP_GOOGLE_OAUTH_TIMEOUT" });
});

test("ID token binding rejects a mismatched nonce, audience, issuer or expiration", () => {
  const validClaims = {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    nonce: "expected-nonce",
    exp: Math.floor(Date.now() / 1000) + 300,
  };
  assert.equal(
    validateIdTokenBinding(token(validClaims), {
      clientId: CLIENT_ID,
      nonce: "expected-nonce",
    }).split(".").length,
    3,
  );
  for (const claims of [
    { ...validClaims, nonce: "other" },
    { ...validClaims, aud: "other-client" },
    { ...validClaims, iss: "https://example.com" },
    { ...validClaims, exp: 1 },
  ]) {
    assert.throws(
      () => validateIdTokenBinding(token(claims), { clientId: CLIENT_ID, nonce: "expected-nonce" }),
      GoogleOAuthFailure,
    );
  }
});

test("token exchange exposes only a stable provider failure code", async () => {
  let authorizationUrl;
  const controller = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async (url) => {
      authorizationUrl = url;
    },
    fetchImpl: async () =>
      new Response(JSON.stringify({ error: "invalid_client", error_description: "sensitive" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
  });

  const result = assert.rejects(controller.start(), {
    code: "DESKTOP_GOOGLE_OAUTH_TOKEN_INVALID_CLIENT",
  });
  const opened = new URL(await until(() => authorizationUrl));
  const callback = new URL(opened.searchParams.get("redirect_uri"));
  callback.searchParams.set("code", "authorization-code");
  callback.searchParams.set("state", opened.searchParams.get("state"));
  const browserResponse = await fetch(callback);

  assert.equal(browserResponse.status, 502);
  assert.match(await browserResponse.text(), /DESKTOP_GOOGLE_OAUTH_TOKEN_INVALID_CLIENT/);
  await result;
});

test("token exchange classifies invalid requests without exposing provider details", async () => {
  let authorizationUrl;
  const controller = createGoogleOAuthController({
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    openExternal: async (url) => {
      authorizationUrl = url;
    },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          error: "invalid_request",
          error_description: "The client_secret parameter is required",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      ),
  });

  const result = assert.rejects(controller.start(), {
    code: "DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED",
  });
  const opened = new URL(await until(() => authorizationUrl));
  const callback = new URL(opened.searchParams.get("redirect_uri"));
  callback.searchParams.set("code", "authorization-code");
  callback.searchParams.set("state", opened.searchParams.get("state"));
  const browserResponse = await fetch(callback);

  const browserPage = await browserResponse.text();
  assert.match(browserPage, /DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED/);
  assert.doesNotMatch(browserPage, /parameter is required/);
  await result;
});
