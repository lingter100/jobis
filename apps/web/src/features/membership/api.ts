export type MembershipPlan = "FREE" | "PLUS";
export type AiTaskType = "DRAFT" | "REVISION";

/** GET /api/v1/membership 응답 (docs/contracts/membership.md). FREE면 plusEndsAt·currentPeriod가 null이다. */
export type Membership = {
  plan: MembershipPlan;
  plusEndsAt: string | null;
  currentPeriod: {
    id: number;
    source: "PAYMENT" | "ADMIN";
    startsAt: string;
    endsAt: string;
  } | null;
  usage: { taskType: AiTaskType; used: number; limit: number }[];
  resetsAt: string;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class MembershipApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "MembershipApiError";
  }
}

export async function fetchMembership(signal: AbortSignal): Promise<Membership> {
  try {
    const response = await fetch(`${API_BASE_URL}/api/v1/membership`, {
      signal,
      credentials: "include",
      cache: "no-store",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { code?: string; message?: string };
      throw new MembershipApiError(
        body.message || "멤버십 정보를 불러오지 못했습니다.",
        response.status,
        body.code || "MEMBERSHIP_REQUEST_FAILED",
      );
    }
    return (await response.json()) as Membership;
  } catch (error) {
    if (error instanceof TypeError) {
      throw new MembershipApiError(
        "서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        0,
        "NETWORK_ERROR",
      );
    }
    throw error;
  }
}
