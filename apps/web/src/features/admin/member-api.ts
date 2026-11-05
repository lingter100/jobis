import { adminRequest } from "@/features/admin/api";
import type { AdminLevel } from "@/features/auth/api";

export type MemberStatus = "ACTIVE" | "SUSPENDED" | "WITHDRAWN";

export const MEMBER_STATUS_LABEL: Record<MemberStatus, string> = {
  ACTIVE: "이용 중",
  SUSPENDED: "정지",
  WITHDRAWN: "탈퇴",
};

/** 경고(기록만) | 3·7·30일 정지 | 영구 정지 (ADR-0087) */
export type SanctionType = "WARNING" | "SUSPEND_3D" | "SUSPEND_7D" | "SUSPEND_30D" | "PERMANENT";

export const SANCTION_TYPES: SanctionType[] = [
  "WARNING",
  "SUSPEND_3D",
  "SUSPEND_7D",
  "SUSPEND_30D",
  "PERMANENT",
];

export const SANCTION_LABEL: Record<SanctionType, string> = {
  WARNING: "경고",
  SUSPEND_3D: "3일 정지",
  SUSPEND_7D: "7일 정지",
  SUSPEND_30D: "30일 정지",
  PERMANENT: "영구 정지",
};

export type AdminMember = {
  id: number;
  /** 가린 이메일 (us**@example.com). 전체 이메일은 adminMemberApi.email로만 받는다 */
  email: string;
  nickname: string;
  role: "USER" | "ADMIN";
  status: MemberStatus;
  createdAt: string;
  suspendedAt: string | null;
  suspendReason: string | null;
  /** 정지 종료 시각. 정지 중인데 null이면 영구 정지 */
  suspendedUntil: string | null;
};

export type MemberSanction = {
  id: number;
  type: SanctionType;
  reason: string;
  startedAt: string;
  endsAt: string | null;
  createdByNickname: string | null;
  releasedAt: string | null;
  /** 해제한 관리자. 기간 만료·새 정지로 대체면 null */
  releasedByNickname: string | null;
  releaseReason: string | null;
};

export type ReceivedReport = {
  id: number;
  targetType: "MEMBER" | "POST" | "COMMENT";
  targetId: number;
  reason: string;
  status: "RECEIVED" | "RESOLVED" | "REJECTED";
  createdAt: string;
};

export type MemberInquirySummary = {
  id: number;
  inquiryNo: string;
  type: string;
  status: string;
  createdAt: string;
};

/** 회원 상세. 각 목록은 최근 50건이고 자료 본문은 없다 */
export type AdminMemberDetail = {
  member: AdminMember;
  sanctions: MemberSanction[];
  receivedReports: ReceivedReport[];
  inquiries: MemberInquirySummary[];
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
  detail: (id: number) => adminRequest<AdminMemberDetail>(`/admin/members/${id}/detail`),
  /** 전체 이메일. '보기'를 누를 때만 부른다 */
  email: (id: number) => adminRequest<{ email: string }>(`/admin/members/${id}/email`),
  /** 경고·정지. 정지 중 다시 정지하면 기존 정지를 대체한다 */
  suspend: (id: number, type: SanctionType, reason: string) =>
    adminRequest<AdminMember>(`/admin/members/${id}/suspend`, {
      method: "POST",
      body: { type, reason },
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
