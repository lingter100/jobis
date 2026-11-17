/** 로그인 화면에 들어오기 직전에 보던 화면. 로그인에 성공하면 그 화면으로 돌려보낸다. */
const KEY = "jobis:return-to";

/** 사이트 안의 주소만 돌아갈 곳으로 받는다. 바깥 주소와 로그인 화면 자신은 받지 않는다. */
export function safeReturnPath(value: string | null | undefined) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return /^\/auth(\/|\?|#|$)/.test(value) ? null : value;
}

export function rememberReturnPath(path: string) {
  const safe = safeReturnPath(path);
  if (!safe) return;
  try {
    window.sessionStorage.setItem(KEY, safe);
  } catch {
    // 저장소를 쓸 수 없으면 로그인 뒤 홈으로 간다.
  }
}

/** 주소의 returnTo가 먼저이고, 없으면 기억해 둔 화면을 쓴다. 한 번 쓰면 지운다. */
export function takeReturnPath(search: string) {
  const fromQuery = safeReturnPath(new URLSearchParams(search).get("returnTo"));
  let stored: string | null = null;
  try {
    stored = safeReturnPath(window.sessionStorage.getItem(KEY));
    window.sessionStorage.removeItem(KEY);
  } catch {
    stored = null;
  }
  return fromQuery ?? stored;
}
