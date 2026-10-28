import { adminRequest } from "@/features/admin/api";

export type MemberStatus = "ACTIVE" | "SUSPENDED" | "WITHDRAWN";

export const MEMBER_STATUS_LABEL: Record<MemberStatus, string> = {
  ACTIVE: "이용 중",
  SUSPENDED: "정지",
  WITHDRAWN: "탈퇴",
};

export type AdminMember = {
  id: number;
  email: string;
  nickname: string;
  role: "USER" | "ADMIN";
  status: MemberStatus;
  createdAt: string;
  suspendedAt: string | null;
  suspendReason: string | null;
};

export type AdminMemberPage = {
  items: AdminMember[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type AdminAccount = {
  id: number;
  email: string;
  nickname: string;
  status: MemberStatus;
  createdAt: string;
};

/** 초기 비밀번호는 이 응답에서 한 번만 받는다. */
export type IssuedAdminAccount = {
  id: number;
  email: string;
  nickname: string;
  initialPassword: string;
};

/** WF-ADM-08 회원 관리. 목록은 일반 회원만 준다. */
export const adminMemberApi = {
  list: (page: number, query: string, status: MemberStatus | null) => {
    const params = new URLSearchParams({ page: String(page), size: "20" });
    if (query.trim()) params.set("query", query.trim());
    if (status) params.set("status", status);
    return adminRequest<AdminMemberPage>(`/admin/members?${params}`);
  },
  get: (id: number) => adminRequest<AdminMember>(`/admin/members/${id}`),
  suspend: (id: number, reason: string) =>
    adminRequest<AdminMember>(`/admin/members/${id}/suspend`, {
      method: "POST",
      body: { reason },
    }),
  /** 이용 중지된 관리자 계정도 이 API로 다시 쓰게 한다. */
  unsuspend: (id: number, reason?: string) =>
    adminRequest<AdminMember>(`/admin/members/${id}/unsuspend`, {
      method: "POST",
      body: reason?.trim() ? { reason } : undefined,
    }),
};

/** SC-39 관리자 계정 (ADR-0071). */
export const adminAccountApi = {
  list: () => adminRequest<AdminAccount[]>("/admin/accounts"),
  issue: (email: string, name: string) =>
    adminRequest<IssuedAdminAccount>("/admin/accounts", {
      method: "POST",
      body: { email, name },
    }),
  suspend: (id: number, reason: string) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/suspend`, {
      method: "POST",
      body: { reason },
    }),
};
