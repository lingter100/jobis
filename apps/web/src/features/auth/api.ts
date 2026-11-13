export type AuthUser = {
  id: number;
  email: string;
  nickname: string;
  role: "USER" | "ADMIN";
  /** 발급한 관리자 계정이 초기 비밀번호를 아직 바꾸지 않았으면 true (ADR-0072) */
  passwordChangeRequired: boolean;
  /** 관리자 권한 단계. 일반 회원은 null (ADR-0090) */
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
  /** false면 서버가 가입 전 이메일 인증을 요구하지 않아 메일을 보내지 않았다. 바로 가입 정보를 입력한다 */
  verificationRequired?: boolean;
  expiresAt: string | null;
  resendAvailableAt: string | null;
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

/**
 * CSRF 토큰을 받아 함께 보내는 요청. 토큰 거부(403 ACCESS_DENIED)는 한 번만 토큰을 새로 받아 다시 보낸다.
 *
 * CSRF 쿠키가 아직 없는 브라우저(메일의 인증 링크를 다른 기기에서 연 경우 등)에서는 동시에 나간 요청마다 서버가 서로
 * 다른 토큰을 쿠키로 내려, 방금 받은 토큰과 마지막에 남은 쿠키가 어긋날 수 있다. 거부된 요청은 처리되지 않았으므로
 * 다시 보내도 안전하다.
 */
async function requestWithCsrf<T>(path: string, init: RequestInit = {}): Promise<T> {
  const send = async () =>
    request<T>(path, { ...init, headers: { ...(await csrfHeaders()), ...init.headers } });
  try {
    return await send();
  } catch (error) {
    if (error instanceof AuthApiError && error.status === 403 && error.code === "ACCESS_DENIED") {
      return send();
    }
    throw error;
  }
}

export const authApi = {
  me: () => request<AuthUser>("/api/v1/auth/me"),

  async signup(payload: SignupPayload) {
    return requestWithCsrf<AuthUser>("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async requestSignupEmailVerification(email: string) {
    return requestWithCsrf<SignupEmailVerificationRequestResult>(
      "/api/v1/auth/signup/email-verification/request",
      {
        method: "POST",
        body: JSON.stringify({ email }),
      },
    );
  },

  async confirmSignupEmailVerification(token: string) {
    return requestWithCsrf<SignupEmailVerificationConfirmResult>(
      "/api/v1/auth/signup/email-verification/confirm",
      {
        method: "POST",
        body: JSON.stringify({ token }),
      },
    );
  },

  async login(payload: LoginPayload) {
    return requestWithCsrf<AuthUser>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async requestPasswordReset(email: string) {
    return requestWithCsrf<PasswordResetRequestResult>("/api/v1/auth/password-reset/request", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },

  /** 일치하는 계정이 없으면 빈 목록. 요청이 많으면 429 FIND_EMAIL_RATE_LIMITED */
  async findEmail(realName: string, phoneNumber: string) {
    return requestWithCsrf<{ accounts: FoundAccount[] }>("/api/v1/auth/find-email", {
      method: "POST",
      body: JSON.stringify({ realName, phoneNumber }),
    });
  },

  async completePasswordReset(token: string, newPassword: string) {
    await requestWithCsrf<void>("/api/v1/auth/password-reset/confirm", {
      method: "POST",
      body: JSON.stringify({ token, newPassword }),
    });
  },

  async googleAuthenticate(payload: GoogleAuthPayload) {
    return requestWithCsrf<AuthUser>("/api/v1/auth/google", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  /** 관리자 전용 로그인. 일반 회원 계정은 403 ADMIN_ACCOUNT_REQUIRED */
  async adminLogin(payload: LoginPayload) {
    return requestWithCsrf<AuthUser>("/api/v1/admin/auth/login", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async changeAdminPassword(payload: PasswordChangePayload) {
    await requestWithCsrf<void>("/api/v1/admin/auth/password", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  connections: () => request<AuthConnections>("/api/v1/auth/connections"),

  async linkGoogle(credential: string, password: string) {
    return requestWithCsrf<AuthConnections>("/api/v1/auth/google/link", {
      method: "POST",
      body: JSON.stringify({ credential, password }),
    });
  },

  async logout() {
    await requestWithCsrf<void>("/api/v1/auth/logout", {
      method: "POST",
    });
  },
};
