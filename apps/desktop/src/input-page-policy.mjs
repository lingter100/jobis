import { lgReadRequest } from "../../../services/runner/src/lg-policy.ts";

/** 확인된 조회 POST 외 동의/로그인/저장 API 예외는 추측해서 열지 않는다. */
export function inputPageRequestAllowed(request, origin) {
  try {
    const target = new URL(request.url());
    const source = new URL(origin);
    return (
      source.protocol === "https:" &&
      source.origin === origin &&
      target.protocol === "https:" &&
      !target.username &&
      !target.password &&
      (!target.port || target.port === "443") &&
      (["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
        lgReadRequest(source.hostname, target, request.method())) &&
      (!request.isNavigationRequest() || target.origin === origin)
    );
  } catch {
    return false;
  }
}
