import { adminRequest } from "@/features/admin/api";
import type { AiTaskType, MembershipOrder, MembershipPlan } from "@/features/membership/api";

/** 조회 시각 기준 적용 중 | 시작 전 | 끝남 | 회수됨 */
export type MembershipPeriodState = "ACTIVE" | "SCHEDULED" | "ENDED" | "REVOKED";

export const PERIOD_STATE_LABEL: Record<MembershipPeriodState, string> = {
  ACTIVE: "적용 중",
  SCHEDULED: "시작 전",
  ENDED: "끝남",
  REVOKED: "회수됨",
};

export const PERIOD_SOURCE_LABEL: Record<"PAYMENT" | "ADMIN", string> = {
  PAYMENT: "결제",
  ADMIN: "관리자 부여",
};

export const REVOKE_REASON_LABEL: Record<"REFUND" | "ADMIN_REVOKE", string> = {
  REFUND: "환불",
  ADMIN_REVOKE: "관리자 회수",
};

export const AI_TASK_LABEL: Record<AiTaskType, string> = {
  DRAFT: "AI 초안",
  REVISION: "AI 첨삭",
};

export type MembershipPeriod = {
  id: number;
  source: "PAYMENT" | "ADMIN";
  orderId: string | null;
  startsAt: string;
  endsAt: string;
  aiRequestCount: number;
  revokedAt: string | null;
  revokeReason: "REFUND" | "ADMIN_REVOKE" | null;
  state: MembershipPeriodState;
};

/** GET /admin/members/{id}/membership. 기간·주문은 최근 50건 */
export type AdminMemberMembership = {
  plan: MembershipPlan;
  plusEndsAt: string | null;
  periods: MembershipPeriod[];
  orders: MembershipOrder[];
};

export type AiUsageItem = {
  memberId: number;
  /** 가린 이메일. 전체 이메일은 회원 상세의 '보기'로만 본다 */
  maskedEmail: string;
  nickname: string;
  usageDate: string;
  taskType: AiTaskType;
  requestCount: number;
};

export type AiUsagePage = {
  items: AiUsageItem[];
  from: string;
  to: string;
  page: number;
  size: number;
  hasNext: boolean;
};

export type AiUsageFilter = {
  /** YYYY-MM-DD, 한국 날짜. 범위는 최대 31일 */
  from: string;
  to: string;
  query: string;
  taskType: AiTaskType | null;
};

const PAGE_SIZE = 50;

/** 관리자 멤버십·AI 사용량 API (WF-ADM-12, docs/contracts/membership.md 관리자 API). */
export const adminMembershipApi = {
  detail: (memberId: number) =>
    adminRequest<AdminMemberMembership>(`/admin/members/${memberId}/membership`),

  grant: (memberId: number, days: number, reason: string) =>
    adminRequest<MembershipPeriod>(`/admin/members/${memberId}/membership/grants`, {
      method: "POST",
      body: { days, reason },
    }),

  revoke: (memberId: number, periodId: number, reason: string) =>
    adminRequest<MembershipPeriod>(
      `/admin/members/${memberId}/membership/grants/${periodId}/revoke`,
      { method: "POST", body: { reason } },
    ),

  aiUsage: (filter: AiUsageFilter, page: number) => {
    const params = new URLSearchParams({
      from: filter.from,
      to: filter.to,
      page: String(page),
      size: String(PAGE_SIZE),
    });
    if (filter.query.trim()) params.set("query", filter.query.trim());
    if (filter.taskType) params.set("taskType", filter.taskType);
    return adminRequest<AiUsagePage>(`/admin/ai-usage?${params.toString()}`);
  },
};
