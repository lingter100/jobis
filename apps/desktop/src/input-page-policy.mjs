/** 첫 관찰 연결은 읽기 요청만 허용한다. 동의/로그인/저장 API 예외는 추측해서 열지 않는다. */
export function inputPageRequestAllowed(request, origin) {
  try {
    const target = new URL(request.url());
    return (
      target.protocol === "https:" &&
      !target.username &&
      !target.password &&
      (!target.port || target.port === "443") &&
      ["GET", "HEAD", "OPTIONS"].includes(request.method()) &&
      (!request.isNavigationRequest() || target.origin === origin)
    );
  } catch {
    return false;
  }
}
