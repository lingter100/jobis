const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

type ApiErrorBody = {
  code?: string;
  message?: string;
  details?: Record<string, string>;
};

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    /** 입력값 오류일 때 필드별 사유 */
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

async function send(path: string, init: RequestInit) {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new AdminApiError(
      body.message || "요청을 처리하지 못했어요.",
      body.code || "ADMIN_REQUEST_FAILED",
      response.status,
      body.details,
    );
  }
  return response;
}

/**
 * 관리자 API 공통 요청. 상태를 바꾸는 요청은 CSRF 토큰을 먼저 받는다.
 * 권한은 서버가 매 요청 검사하므로 화면은 오류 코드에 맞는 안내만 한다.
 */
export async function adminRequest<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  let headers: Record<string, string> = {};
  if (method !== "GET") {
    const csrfResponse = await send("/auth/csrf", { method: "GET" });
    const csrf = (await csrfResponse.json()) as { token: string; headerName: string };
    headers = { [csrf.headerName]: csrf.token };
  }
  const response = await send(path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** 오류를 화면 문구로 바꾼다. 입력값 오류면 필드별 사유를 이어 붙인다. */
export function adminErrorMessage(error: unknown) {
  if (!(error instanceof AdminApiError))
    return "서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.";
  const details = Object.values(error.details);
  return details.length > 0 ? details.join(" ") : error.message;
}
