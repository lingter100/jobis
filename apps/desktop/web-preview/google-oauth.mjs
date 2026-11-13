import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const AUTHORIZATION_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const CALLBACK_PATH = "/oauth2/callback";
const GOOGLE_ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
const DEFAULT_TIMEOUT_MS = 180_000;
const TOKEN_FAILURE_CODES = new Map([
  ["invalid_client", "DESKTOP_GOOGLE_OAUTH_TOKEN_INVALID_CLIENT"],
  ["invalid_grant", "DESKTOP_GOOGLE_OAUTH_TOKEN_INVALID_GRANT"],
  ["redirect_uri_mismatch", "DESKTOP_GOOGLE_OAUTH_TOKEN_REDIRECT_URI_MISMATCH"],
]);

function tokenFailureFromPayload(payload) {
  const providerCode = typeof payload?.error === "string" ? payload.error : "";
  if (providerCode !== "invalid_request") {
    return TOKEN_FAILURE_CODES.get(providerCode) || "DESKTOP_GOOGLE_OAUTH_TOKEN_EXCHANGE_FAILED";
  }
  const description =
    typeof payload?.error_description === "string" ? payload.error_description.toLowerCase() : "";
  if (description.includes("client_secret")) {
    return "DESKTOP_GOOGLE_OAUTH_TOKEN_CLIENT_SECRET_REQUIRED";
  }
  if (description.includes("code_verifier") || description.includes("code challenge")) {
    return "DESKTOP_GOOGLE_OAUTH_TOKEN_PKCE_INVALID";
  }
  if (description.includes("redirect_uri")) {
    return "DESKTOP_GOOGLE_OAUTH_TOKEN_REDIRECT_URI_INVALID";
  }
  if (description.includes("authorization code")) {
    return "DESKTOP_GOOGLE_OAUTH_TOKEN_AUTHORIZATION_CODE_INVALID";
  }
  return "DESKTOP_GOOGLE_OAUTH_TOKEN_REQUEST_INVALID";
}

export class GoogleOAuthFailure extends Error {
  constructor(code) {
    super(code);
    this.name = "GoogleOAuthFailure";
    this.code = code;
  }
}

function base64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

function safeEqual(left, right) {
  const leftBytes = Buffer.from(left);
  const rightBytes = Buffer.from(right);
  return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}

function parseIdTokenClaims(idToken) {
  if (typeof idToken !== "string" || idToken.length > 16_384) {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_ID_TOKEN_INVALID");
  }
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_ID_TOKEN_INVALID");
  }
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_ID_TOKEN_INVALID");
  }
}

export function validateIdTokenBinding(idToken, { clientId, nonce, now = Date.now() }) {
  const claims = parseIdTokenClaims(idToken);
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  const valid =
    GOOGLE_ISSUERS.has(claims.iss) &&
    audience.includes(clientId) &&
    typeof claims.nonce === "string" &&
    safeEqual(claims.nonce, nonce) &&
    typeof claims.exp === "number" &&
    claims.exp * 1000 > now - 30_000;
  if (!valid) {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_ID_TOKEN_INVALID");
  }
  return idToken;
}

export function createAuthorizationUrl({ clientId, redirectUri, state, nonce, codeChallenge }) {
  const url = new URL(AUTHORIZATION_ENDPOINT);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    nonce,
    prompt: "select_account",
  }).toString();
  return url.toString();
}

function browserPage(title, message) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${title}</title><style>body{font-family:system-ui,sans-serif;margin:0;background:#fbfaf7;color:#1c1d22;display:grid;min-height:100vh;place-items:center}main{max-width:32rem;padding:2rem;text-align:center}h1{font-size:1.25rem}p{color:#5c5e68;line-height:1.7}</style></head><body><main><h1>${title}</h1><p>${message}</p></main></body></html>`;
}

function sendBrowserPage(response, status, title, message) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "text/html; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(browserPage(title, message));
}

async function exchangeCode(
  fetchImpl,
  { clientId, clientSecret, code, codeVerifier, redirectUri, nonce },
) {
  let response;
  try {
    response = await fetchImpl(TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_TOKEN_NETWORK_FAILED");
  }
  if (!response.ok) {
    let failureCode = "DESKTOP_GOOGLE_OAUTH_TOKEN_EXCHANGE_FAILED";
    try {
      const errorPayload = await response.json();
      failureCode = tokenFailureFromPayload(errorPayload);
    } catch {
      // 공급자 응답 원문은 로그나 화면에 남기지 않고 안정된 내부 코드만 사용한다.
    }
    throw new GoogleOAuthFailure(failureCode);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_TOKEN_EXCHANGE_FAILED");
  }
  return validateIdTokenBinding(payload.id_token, { clientId, nonce });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    const failed = (error) => reject(error);
    server.once("error", failed);
    server.listen({ host: "127.0.0.1", port: 0, exclusive: true }, () => {
      server.off("error", failed);
      resolve();
    });
  });
}

/** 시스템 브라우저와 loopback 콜백을 사용하는 단일 Google 로그인 흐름. 토큰은 메모리에만 둔다. */
export function createGoogleOAuthController({
  clientId,
  clientSecret,
  openExternal,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  serverFactory = createServer,
}) {
  let pending = null;

  function finish(operation, error, credential) {
    if (operation.settled) return;
    operation.settled = true;
    if (operation.timer) clearTimeout(operation.timer);
    if (operation.server?.listening) operation.server.close();
    if (pending === operation) pending = null;
    if (error) operation.reject(error);
    else operation.resolve(credential);
  }

  async function handleCallback(operation, request, response) {
    const requestUrl = new URL(request.url || "/", "http://127.0.0.1");
    if (request.method !== "GET" || requestUrl.pathname !== CALLBACK_PATH) {
      response.writeHead(requestUrl.pathname === "/favicon.ico" ? 204 : 404, {
        "Cache-Control": "no-store",
      });
      response.end();
      return;
    }
    const returnedState = requestUrl.searchParams.get("state") || "";
    if (!safeEqual(returnedState, operation.state)) {
      sendBrowserPage(response, 400, "로그인 요청을 확인할 수 없습니다", "Jobis 앱에서 Google 로그인을 다시 시작해 주세요.");
      return;
    }
    if (requestUrl.searchParams.has("error")) {
      sendBrowserPage(response, 200, "Google 로그인이 취소되었습니다", "이 창을 닫고 Jobis 앱으로 돌아가 주세요.");
      finish(operation, new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CANCELLED"));
      return;
    }
    const code = requestUrl.searchParams.get("code");
    if (!code) {
      sendBrowserPage(response, 400, "로그인 응답이 올바르지 않습니다", "이 창을 닫고 Jobis 앱에서 다시 시도해 주세요.");
      finish(operation, new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CALLBACK_INVALID"));
      return;
    }
    try {
      const credential = await exchangeCode(fetchImpl, {
        clientId,
        clientSecret,
        code,
        codeVerifier: operation.codeVerifier,
        redirectUri: operation.redirectUri,
        nonce: operation.nonce,
      });
      sendBrowserPage(response, 200, "Google 로그인이 완료되었습니다", "이 창을 닫고 Jobis 앱으로 돌아가 주세요.");
      finish(operation, null, credential);
    } catch (error) {
      const failure =
        error instanceof GoogleOAuthFailure
          ? error
          : new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_FAILED");
      sendBrowserPage(
        response,
        502,
        "Google 로그인을 완료하지 못했습니다",
        `오류 코드: ${failure.code}. 이 창을 닫고 Jobis 앱에서 다시 시도해 주세요.`,
      );
      finish(operation, failure);
    }
  }

  function start() {
    if (!clientId || !clientSecret) {
      return Promise.reject(
        new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_NOT_CONFIGURED"),
      );
    }
    if (pending) {
      return Promise.reject(new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_IN_PROGRESS"));
    }
    const operation = {
      codeVerifier: base64Url(randomBytes(64)),
      nonce: base64Url(randomBytes(32)),
      state: base64Url(randomBytes(32)),
      redirectUri: "",
      server: null,
      timer: null,
      settled: false,
      resolve: null,
      reject: null,
    };
    const result = new Promise((resolve, reject) => {
      operation.resolve = resolve;
      operation.reject = reject;
    });
    pending = operation;

    void (async () => {
      try {
        operation.server = serverFactory((request, response) => {
          void handleCallback(operation, request, response);
        });
        operation.server.on("error", () => {
          finish(operation, new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CALLBACK_INVALID"));
        });
        await listen(operation.server);
        if (operation.settled) return;
        const address = operation.server.address();
        if (!address || typeof address === "string") {
          throw new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CALLBACK_INVALID");
        }
        operation.redirectUri = `http://127.0.0.1:${address.port}${CALLBACK_PATH}`;
        const codeChallenge = base64Url(
          createHash("sha256").update(operation.codeVerifier).digest(),
        );
        const authorizationUrl = createAuthorizationUrl({
          clientId,
          redirectUri: operation.redirectUri,
          state: operation.state,
          nonce: operation.nonce,
          codeChallenge,
        });
        operation.timer = setTimeout(
          () =>
            finish(
              operation,
              new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_TIMEOUT"),
            ),
          timeoutMs,
        );
        operation.timer.unref?.();
        try {
          await openExternal(authorizationUrl);
        } catch {
          finish(
            operation,
            new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_BROWSER_OPEN_FAILED"),
          );
        }
      } catch (error) {
        finish(
          operation,
          error instanceof GoogleOAuthFailure
            ? error
            : new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CALLBACK_INVALID"),
        );
      }
    })();
    return result;
  }

  function cancel() {
    if (!pending) return false;
    finish(pending, new GoogleOAuthFailure("DESKTOP_GOOGLE_OAUTH_CANCELLED"));
    return true;
  }

  return { start, cancel, isPending: () => Boolean(pending) };
}
