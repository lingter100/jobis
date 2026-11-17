import { lgReadRequest } from "../../../services/runner/src/lg-policy.ts";
import { inputSessionPolicy } from "./input-site-session.mjs";
import { mrsReadRequest } from "./mrs-read-policy.mjs";
import { inputCaptchaRequestAllowed } from './input-captcha-policy.mjs';
import { hanwhaReadRequest, hanwhaLoginRequest, hanwhaQueueRequest } from './hanwha-entry.mjs';

/** 공개 로그인 클라이언트에서 확인한 요청만 수동 인증 창에 추가한다. 인증 본문은 읽지 않는다. */
function observedGreetingLoginRequest(request, origin, target) {
  if (origin !== 'https://radexel-hr.career.greetinghr.com' ||
    target.href !== 'https://api.greetinghr.com/service/ats/recruit/applicant/auth/v1.0/login' ||
    request.method() !== 'POST' || request.isNavigationRequest() ||
    !['xhr', 'fetch'].includes(request.resourceType())) return false;
  const source = new URL(request.frame().url());
  return source.origin === origin && /^\/(?:ko|en)\/a\/login\/?$/.test(source.pathname);
}

/** 재조회에는 로그인 연장·사전 업로드·저장 예외가 없다. */
export function inputReadbackRequestAllowed(request, origin) {
  return ["GET", "HEAD", "OPTIONS"].includes(request.method()) && inputPageRequestAllowed(request, origin);
}

/** 사용자가 직접 로그인하는 별도 창에만 적용한다. 자동 입력은 이 정책을 쓰지 않는다. */
export function inputLoginRequestAllowed(request, origin, loginFlow = /** @type {any} */ (undefined)) {
  try {
    const target = new URL(request.url()),
      policy = inputSessionPolicy(origin);
    if (
      policy.origin !== origin ||
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      (target.port && target.port !== "443")
    )
      return false;
    const authentication = loginFlow?.requestAllowed(request);
    if (authentication !== undefined) return authentication;
    if(inputCaptchaRequestAllowed(request,origin))return true;
    if(hanwhaReadRequest(request,origin)||hanwhaLoginRequest(request,origin)||hanwhaQueueRequest(request,origin))return true;
    if(observedGreetingLoginRequest(request,origin,target))return true;
    if (request.isNavigationRequest()) return target.origin === origin;
    return (
      ["GET", "HEAD", "OPTIONS"].includes(request.method()) ||
      policy.origins.includes(target.origin)
    );
  } catch {
    return false;
  }
}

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
        lgReadRequest(source.hostname, target, request.method()) ||
        hanwhaReadRequest(request,origin) ||
        mrsReadRequest(request, origin)) &&
      (!request.isNavigationRequest() || target.origin === origin)
    );
  } catch {
    return false;
  }
}
