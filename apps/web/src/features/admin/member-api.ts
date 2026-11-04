import { adminRequest } from "@/features/admin/api";
import type { AdminLevel } from "@/features/auth/api";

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

/** ACTIVE(이용 중) | SUSPENDED(이용 중지) | REVOKED(해지, 되돌릴 수 없음) */
export type AdminAccountStatus = "ACTIVE" | "SUSPENDED" | "REVOKED";

export type AdminAccount = {
  id: number;
  email: string;
  nickname: string;
  status: AdminAccountStatus;
  level: AdminLevel;
  realName: string | null;
  department: string | null;
  workPhone: string | null;
  createdAt: string;
  revokedAt: string | null;
};

export type IssueAdminAccountInput = {
  email: string;
  /** 표시 이름(닉네임). 회원 닉네임과 겹치면 안 된다 */
  name: string;
  realName: string;
  department: string;
  workPhone?: string;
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
  /** 일반 회원만. 관리자 계정은 adminAccountApi.unsuspend를 쓴다. */
  unsuspend: (id: number, reason?: string) =>
    adminRequest<AdminMember>(`/admin/members/${id}/unsuspend`, {
      method: "POST",
      body: reason?.trim() ? { reason } : undefined,
    }),
};

/** SC-39 관리자 계정 (ADR-0072·0086). 최고 관리자만 호출할 수 있다. */
export const adminAccountApi = {
  list: () => adminRequest<AdminAccount[]>("/admin/accounts"),
  issue: (input: IssueAdminAccountInput) =>
    adminRequest<IssuedAdminAccount>("/admin/accounts", {
      method: "POST",
      body: { ...input, workPhone: input.workPhone?.trim() || undefined },
    }),
  suspend: (id: number, reason: string) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/suspend`, {
      method: "POST",
      body: { reason },
    }),
  unsuspend: (id: number, reason?: string) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/unsuspend`, {
      method: "POST",
      body: reason?.trim() ? { reason } : undefined,
    }),
  changeLevel: (id: number, level: AdminLevel) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/level`, {
      method: "PUT",
      body: { level },
    }),
  /** 다른 관리자의 실명·소속·업무 연락처를 고친다. 연락처를 비우면 지운다. */
  updateProfile: (id: number, input: { realName: string; department: string; workPhone: string }) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/profile`, {
      method: "PUT",
      body: input,
    }),
  /** 해지는 되돌릴 수 없다. 사유 필수. */
  revoke: (id: number, reason: string) =>
    adminRequest<AdminAccount>(`/admin/accounts/${id}/revoke`, {
      method: "POST",
      body: { reason },
    }),
};
