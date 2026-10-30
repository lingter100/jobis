/** 첫 API 요청들이 서로 다른 CSRF 쿠키를 만드는 경쟁을 막는다. 값은 외부에 노출하지 않는다. */
export function createSessionBootstrap(session, origin) {
  let pending;
  return function ensureSession() {
    if (!pending) {
      pending = (async () => {
        const response = await session.fetch(origin + "/api/v1/auth/csrf", {
          credentials: "include", cache: "no-store", redirect: "error",
          bypassCustomProtocolHandlers: true, signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error("PC_SESSION_BOOTSTRAP_FAILED");
        const csrf = await response.json();
        if (csrf.headerName !== "X-XSRF-TOKEN" || typeof csrf.token !== "string" || !csrf.token)
          throw new Error("PC_SESSION_BOOTSTRAP_FAILED");
        const cookies = await session.cookies.get({url: origin});
        if (!cookies.some(cookie => cookie.value === csrf.token))
          throw new Error("PC_SESSION_BOOTSTRAP_FAILED");
      })().catch(error => {pending = undefined; throw error;});
    }
    return pending;
  };
}
