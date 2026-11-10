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

/** GET /api/v1/membership/plans 응답. 값은 서버 설정에서 오며 화면에 고정하지 않는다. */
export type MembershipPlans = {
  testPayment: boolean;
  /** 서버에 토스 테스트 키가 있어 지금 결제할 수 있는지 */
  paymentAvailable: boolean;
  plans: {
    plan: MembershipPlan;
    price: number;
    periodDays: number | null;
    dailyLimits: Record<AiTaskType, number>;
  }[];
};

/** POST /api/v1/membership/orders 응답. 결제위젯은 이 값으로만 띄우며 금액을 바꾸지 않는다. */
export type MembershipOrderCreated = {
  orderId: string;
  orderName: string;
  amount: number;
  testPayment: boolean;
  customerKey: string;
  /** 결제위젯 테스트 클라이언트 키(공개 값) */
  clientKey: string;
};

export type MembershipOrderStatus = "READY" | "PAID" | "FAILED" | "CANCELED";

export type MembershipOrder = {
  orderId: string;
  orderName: string;
  amount: number;
  status: MembershipOrderStatus;
  testPayment: boolean;
  method: string | null;
  createdAt: string;
  approvedAt: string | null;
  canceledAt: string | null;
  refundable: boolean;
};

export type MembershipOrderConfirmed = {
  order: MembershipOrder;
  membership: { plan: MembershipPlan; plusEndsAt: string | null };
};

export type MembershipOrderPage = {
  items: MembershipOrder[];
  page: number;
  size: number;
  hasNext: boolean;
};

/** 모든 결제 화면·결과·내역에 표시하는 문구 (ADR-0149). */
export const TEST_PAYMENT_NOTICE = "테스트 결제이며 실제로 청구되지 않습니다.";

export const ORDER_STATUS_LABELS: Record<MembershipOrderStatus, string> = {
  READY: "결제 대기",
  PAID: "결제 완료",
  FAILED: "결제 실패",
  CANCELED: "환불 완료",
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
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = "MembershipApiError";
  }
}

async function request<T>(
  path: string,
  signal: AbortSignal | undefined,
  fallbackMessage: string,
  init?: RequestInit,
): Promise<T> {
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
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
        details?: Record<string, string>;
      };
      throw new MembershipApiError(
        body.message || fallbackMessage,
        response.status,
        body.code || "MEMBERSHIP_REQUEST_FAILED",
        body.details || {},
      );
    }
    return (await response.json()) as T;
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

async function csrfHeaders(signal?: AbortSignal): Promise<Record<string, string>> {
  const csrf = await request<{ token: string; headerName: string }>(
    "/api/v1/auth/csrf",
    signal,
    "보안 토큰을 받지 못했습니다.",
  );
  return { [csrf.headerName]: csrf.token };
}

export function fetchMembership(signal: AbortSignal): Promise<Membership> {
  return request("/api/v1/membership", signal, "멤버십 정보를 불러오지 못했습니다.");
}

export function fetchMembershipPlans(signal: AbortSignal): Promise<MembershipPlans> {
  return request("/api/v1/membership/plans", signal, "등급 정보를 불러오지 못했습니다.");
}

export async function createMembershipOrder(
  plan: MembershipPlan,
  signal?: AbortSignal,
): Promise<MembershipOrderCreated> {
  return request("/api/v1/membership/orders", signal, "주문을 만들지 못했습니다.", {
    method: "POST",
    headers: await csrfHeaders(signal),
    body: JSON.stringify({ plan }),
  });
}

/** 성공 주소의 값을 그대로 보낸다. 금액·소유 회원 대조와 토스 승인은 서버가 한다. */
export async function confirmMembershipOrder(
  orderId: string,
  paymentKey: string,
  amount: number,
  signal?: AbortSignal,
): Promise<MembershipOrderConfirmed> {
  return request(
    `/api/v1/membership/orders/${encodeURIComponent(orderId)}/confirm`,
    signal,
    "결제를 확인하지 못했습니다.",
    {
      method: "POST",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ paymentKey, amount }),
    },
  );
}

export async function failMembershipOrder(
  orderId: string,
  code: string,
  message: string,
  signal?: AbortSignal,
): Promise<{ order: MembershipOrder }> {
  return request(
    `/api/v1/membership/orders/${encodeURIComponent(orderId)}/fail`,
    signal,
    "결제 실패를 기록하지 못했습니다.",
    {
      method: "POST",
      headers: await csrfHeaders(signal),
      body: JSON.stringify({ code, message }),
    },
  );
}

export function fetchMembershipOrders(
  page: number,
  size: number,
  signal: AbortSignal,
): Promise<MembershipOrderPage> {
  return request(
    `/api/v1/membership/orders?page=${page}&size=${size}`,
    signal,
    "결제 내역을 불러오지 못했습니다.",
  );
}
