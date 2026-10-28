export type AccountLoginMethod = "LOCAL" | "GOOGLE";

export type AccountProfile = {
  id: number;
  email: string;
  nickname: string;
  emailVerified: boolean;
  loginMethods: AccountLoginMethod[];
};

type ApiErrorBody = {
  code?: string;
  message?: string;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class AccountApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "AccountApiError";
  }
}

async function request<T>(path: string, signal: AbortSignal, init?: RequestInit): Promise<T> {
  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal,
      credentials: "include",
      cache: "no-store",
      headers: {
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...init?.headers,
      },
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
      throw new AccountApiError(
        body.message || "계정 정보를 처리하지 못했습니다.",
        response.status,
        body.code || "ACCOUNT_REQUEST_FAILED",
      );
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new AccountApiError(
        "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        0,
        "NETWORK_ERROR",
      );
    }
    throw error;
  }
}

async function csrfHeaders(signal: AbortSignal): Promise<Record<string, string>> {
  const csrf = await request<{ token: string; headerName: string }>("/api/v1/auth/csrf", signal);
  return { [csrf.headerName]: csrf.token };
}

export const accountApi = {
  profile: (signal: AbortSignal) => request<AccountProfile>("/api/v1/account", signal),

  async updateNickname(nickname: string, signal: AbortSignal) {
    return request<AccountProfile>("/api/v1/account", signal, {
      method: "PATCH",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ nickname }),
    });
  },
};

export function accountErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "계정 정보를 처리하지 못했습니다.";
}
