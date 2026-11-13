export type AccountLoginMethod = "LOCAL" | "GOOGLE";

export type AccountProfile = {
  id: number;
  email: string;
  nickname: string;
  emailVerified: boolean;
  loginMethods: AccountLoginMethod[];
  /** 아이디 찾기 본인 확인용. 기존·Google 회원은 비어 있을 수 있다 (ADR-0089) */
  realName: string | null;
  /** 숫자만 저장된 휴대폰 번호 */
  phoneNumber: string | null;
};

export type AccountWithdrawalPayload = {
  password?: string;
  googleCredential?: string;
  confirmation: string;
};

export type EmailVerificationRequestResult = {
  expiresAt: string;
  resendAvailableAt: string;
};

export type CareerType = "NEW" | "EXPERIENCED" | "BOTH";

/** 이력·관심기업 관리(/account/career)의 저장값. 저장한 적이 없으면 revision 0이다. */
export type CareerInterest = {
  ownerId: string;
  revision: number;
  careerType: CareerType | null;
  totalCareerYears: number | null;
  jobCategories: string[];
  companies: string[];
  updatedAt: string | null;
};

export type CareerInterestPayload = Omit<CareerInterest, "ownerId" | "updatedAt"> & {
  expectedOwnerId: string;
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
    if (response.status === 204) return undefined as T;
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

  async updateIdentity(realName: string, phoneNumber: string, signal: AbortSignal) {
    return request<AccountProfile>("/api/v1/account/identity", signal, {
      method: "PUT",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ realName, phoneNumber }),
    });
  },

  async requestEmailVerification(signal: AbortSignal) {
    return request<EmailVerificationRequestResult>("/api/v1/account/email-verification", signal, {
      method: "POST",
      headers: await csrfHeaders(signal),
    });
  },

  async confirmEmailVerification(token: string, signal: AbortSignal) {
    return request<void>("/api/v1/account/email-verification/confirm", signal, {
      method: "POST",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ token }),
    });
  },

  async changePassword(currentPassword: string, newPassword: string, signal: AbortSignal) {
    return request<void>("/api/v1/account/password", signal, {
      method: "POST",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  async withdraw(payload: AccountWithdrawalPayload, signal: AbortSignal) {
    return request<void>("/api/v1/account/withdrawal", signal, {
      method: "POST",
      headers: await csrfHeaders(signal),
      body: JSON.stringify(payload),
    });
  },
};

export const careerInterestApi = {
  get: (signal: AbortSignal) => request<CareerInterest>("/api/v1/account/career-interests", signal),

  async save(payload: CareerInterestPayload, signal: AbortSignal) {
    return request<CareerInterest>("/api/v1/account/career-interests", signal, {
      method: "PUT",
      headers: await csrfHeaders(signal),
      body: JSON.stringify(payload),
    });
  },
};

export function accountErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "계정 정보를 처리하지 못했습니다.";
}
