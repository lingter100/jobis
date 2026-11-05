export type AuthUser = {
  id: number;
  email: string;
  nickname: string;
  role: "USER" | "ADMIN";
  /** 발급한 관리자 계정이 초기 비밀번호를 아직 바꾸지 않았으면 true (ADR-0072) */
  passwordChangeRequired: boolean;
  /** 관리자 권한 단계. 일반 회원은 null (ADR-0086) */
  adminLevel?: AdminLevel | null;
};

/** 최고 관리자(관리자 계정 관리 포함) | 운영자 */
export type AdminLevel = "SUPER" | "OPERATOR";

export type SignupPayload = {
  email: string;
  password: string;
  nickname: string;
  termsAgreed: boolean;
  privacyAgreed: boolean;
  emailVerificationToken: string;
  /** 아이디 찾기 본인 확인용. 화면에서는 필수로 받는다 (ADR-0089) */
  realName?: string;
  phoneNumber?: string;
};

export type SignupEmailVerificationRequestResult = {
  expiresAt: string;
  resendAvailableAt: string;
};

export type SignupEmailVerificationConfirmResult = {
  email: string;
};

export type LoginPayload = {
  email: string;
  password: string;
};

export type GoogleAuthPayload = {
  credential: string;
  signup: boolean;
  nickname?: string;
  termsAgreed: boolean;
  privacyAgreed: boolean;
  realName?: string;
  phoneNumber?: string;
};

/** 아이디 찾기 결과. 휴대폰 번호를 인증하지 않아 가린 이메일만 온다 (ADR-0089) */
export type FoundAccount = {
  maskedEmail: string;
  /** LOCAL(이메일·비밀번호) | GOOGLE */
  loginMethods: ("LOCAL" | "GOOGLE")[];
};

export type PasswordChangePayload = {
  currentPassword: string;
  newPassword: string;
};

export type PasswordResetRequestResult = {
  message: string;
};

export type AuthConnections = {
  googleConnected: boolean;
};

type ApiErrorBody = {
  code?: string;
  message?: string;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "AuthApiError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as ApiErrorBody;
    throw new AuthApiError(
      body.message || "요청을 처리하지 못했습니다.",
      body.code || "AUTH_REQUEST_FAILED",
      response.status,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function csrfHeaders(): Promise<Record<string, string>> {
  const csrf = await request<{ token: string; headerName: string }>("/api/v1/auth/csrf");
  return { [csrf.headerName]: csrf.token };
}

export const authApi = {
  me: () => request<AuthUser>("/api/v1/auth/me"),

  async signup(payload: SignupPayload) {
    return request<AuthUser>("/api/v1/auth/signup", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  async requestSignupEmailVerification(email: string) {
    return request<SignupEmailVerificationRequestResult>(
      "/api/v1/auth/signup/email-verification/request",
      {
        method: "POST",
        headers: await csrfHeaders(),
        body: JSON.stringify({ email }),
      },
    );
  },

  async confirmSignupEmailVerification(token: string) {
    return request<SignupEmailVerificationConfirmResult>(
      "/api/v1/auth/signup/email-verification/confirm",
      {
        method: "POST",
        headers: await csrfHeaders(),
        body: JSON.stringify({ token }),
      },
    );
  },

  async login(payload: LoginPayload) {
    return request<AuthUser>("/api/v1/auth/login", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  async requestPasswordReset(email: string) {
    return request<PasswordResetRequestResult>("/api/v1/auth/password-reset/request", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ email }),
    });
  },

  /** 일치하는 계정이 없으면 빈 목록. 요청이 많으면 429 FIND_EMAIL_RATE_LIMITED */
  async findEmail(realName: string, phoneNumber: string) {
    return request<{ accounts: FoundAccount[] }>("/api/v1/auth/find-email", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ realName, phoneNumber }),
    });
  },

  async completePasswordReset(token: string, newPassword: string) {
    await request<void>("/api/v1/auth/password-reset/confirm", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ token, newPassword }),
    });
  },

  async googleAuthenticate(payload: GoogleAuthPayload) {
    return request<AuthUser>("/api/v1/auth/google", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  /** 관리자 전용 로그인. 일반 회원 계정은 403 ADMIN_ACCOUNT_REQUIRED */
  async adminLogin(payload: LoginPayload) {
    return request<AuthUser>("/api/v1/admin/auth/login", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  async changeAdminPassword(payload: PasswordChangePayload) {
    await request<void>("/api/v1/admin/auth/password", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify(payload),
    });
  },

  connections: () => request<AuthConnections>("/api/v1/auth/connections"),

  async linkGoogle(credential: string, password: string) {
    return request<AuthConnections>("/api/v1/auth/google/link", {
      method: "POST",
      headers: await csrfHeaders(),
      body: JSON.stringify({ credential, password }),
    });
  },

  async logout() {
    await request<void>("/api/v1/auth/logout", {
      method: "POST",
      headers: await csrfHeaders(),
    });
  },
};
