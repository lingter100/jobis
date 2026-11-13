const base = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");

export class PersonalApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
  }
}

/** 개인 자료 요청은 계정 수명이 끝나면 CSRF 조회와 실제 쓰기를 함께 취소한다. */
export async function personalRequest<T>(
  path: string,
  signal: AbortSignal,
  method = "GET",
  body?: unknown,
  requestTimeoutMs = 15000,
): Promise<T> {
  signal.throwIfAborted();
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), requestTimeoutMs);
  const combined = AbortSignal.any([signal, timeout.signal]);
  try {
    let headers: Record<string, string> = {};
    if (method !== "GET") {
      const csrf = await personalRequest<{ token: string; headerName: string }>(
        "/auth/csrf",
        signal,
      );
      combined.throwIfAborted();
      headers = { [csrf.headerName]: csrf.token };
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(`${base}/api/v1${path}`, {
      method,
      signal: combined,
      credentials: "include",
      cache: "no-store",
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new PersonalApiError(
        body.message || "요청을 처리하지 못했습니다.",
        response.status,
        body.code || "REQUEST_FAILED",
      );
    }
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  } catch (error) {
    if (signal.aborted) throw error;
    if (timeout.signal.aborted) {
      throw new PersonalApiError(
        "응답이 늦어 요청을 중단했습니다. 새로고침으로 저장 상태를 확인해 주세요.",
        0,
        "REQUEST_TIMEOUT",
      );
    }
    if (error instanceof TypeError)
      throw new PersonalApiError(
        "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        0,
        "NETWORK_ERROR",
      );
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function personalErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "요청을 처리하지 못했습니다.";
}
