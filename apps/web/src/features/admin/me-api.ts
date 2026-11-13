import { adminRequest } from "@/features/admin/api";
import type { AdminLevel } from "@/features/auth/api";

/** SC-38 관리자 내 정보 */
export type AdminMe = {
  id: number;
  email: string;
  nickname: string;
  level: AdminLevel;
  realName: string | null;
  department: string | null;
  workPhone: string | null;
  createdAt: string;
};

/** ACTIVE(사용 중) | LOGGED_OUT(로그아웃) | EXPIRED(만료) */
export type AdminLoginStatus = "ACTIVE" | "LOGGED_OUT" | "EXPIRED";

export type AdminLogin = {
  loggedInAt: string;
  /** 로그인할 때 받은 브라우저 정보(User-Agent) */
  browser: string | null;
  status: AdminLoginStatus;
};

export type UpdateMyProfileInput = {
  /** 실명이 비어 있을 때만 보낸다. 입력된 실명은 최고 관리자가 고친다. */
  realName?: string;
  department: string;
  workPhone: string;
};

export const ADMIN_LOGIN_STATUS_LABEL: Record<AdminLoginStatus, string> = {
  ACTIVE: "사용 중",
  LOGGED_OUT: "로그아웃",
  EXPIRED: "만료",
};

export const adminMeApi = {
  get: () => adminRequest<AdminMe>("/admin/me"),
  update: (input: UpdateMyProfileInput) =>
    adminRequest<AdminMe>("/admin/me", { method: "PUT", body: input }),
  logins: () => adminRequest<AdminLogin[]>("/admin/me/logins"),
};

/** User-Agent에서 브라우저와 운영체제 이름만 뽑는다. 모르면 원문 앞부분을 보여 준다. */
export function describeBrowser(userAgent: string | null): string {
  if (!userAgent) return "알 수 없음";
  const browser = /Edg\//.test(userAgent)
    ? "Edge"
    : /Whale\//.test(userAgent)
      ? "Whale"
      : /Chrome\//.test(userAgent)
        ? "Chrome"
        : /Firefox\//.test(userAgent)
          ? "Firefox"
          : /Safari\//.test(userAgent)
            ? "Safari"
            : null;
  const os = /Windows/.test(userAgent)
    ? "Windows"
    : /Android/.test(userAgent)
      ? "Android"
      : /iPhone|iPad/.test(userAgent)
        ? "iOS"
        : /Mac OS X/.test(userAgent)
          ? "macOS"
          : /Linux/.test(userAgent)
            ? "Linux"
            : null;
  if (browser || os) return [browser, os].filter(Boolean).join(" · ");
  return userAgent.length > 40 ? `${userAgent.slice(0, 40)}…` : userAgent;
}
