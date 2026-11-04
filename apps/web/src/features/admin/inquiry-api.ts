import { AdminApiError, adminRequest } from "@/features/admin/api";
import type {
  InquiryAttachmentMeta,
  InquiryAuthorType,
  InquiryStatus,
  InquiryType,
} from "@/features/support/inquiry-api";

export type AdminInquirySummary = {
  id: number;
  inquiryNo: string;
  type: InquiryType;
  status: InquiryStatus;
  memberId: number;
  replyEmail: string | null;
  createdAt: string;
  lastAnsweredAt: string | null;
  closedAt: string | null;
};

export type AdminInquiryPage = {
  items: AdminInquirySummary[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type AdminInquiryMessage = {
  id: number;
  authorType: InquiryAuthorType;
  /** 관리자 글에만 있다 */
  authorNickname: string | null;
  body: string;
  createdAt: string;
  attachments: InquiryAttachmentMeta[];
};

export type AdminInquiryDetail = AdminInquirySummary & {
  content: string;
  postingId: string | null;
  postingUrl: string | null;
  answeredAt: string | null;
  closedReason: string | null;
  attachments: InquiryAttachmentMeta[];
  messages: AdminInquiryMessage[];
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

/** multipart 답변과 이미지 응답은 JSON 전용 adminRequest로 보낼 수 없어 따로 요청한다. */
async function sendRaw(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
      details?: Record<string, string>;
    };
    throw new AdminApiError(
      body.message || "요청을 처리하지 못했어요.",
      body.code || "ADMIN_REQUEST_FAILED",
      response.status,
      body.details,
    );
  }
  return response;
}

export const adminInquiryApi = {
  list: (page: number, status: InquiryStatus | null, type: InquiryType | null) => {
    const query = new URLSearchParams({ page: String(page), size: "20" });
    if (status) query.set("status", status);
    if (type) query.set("type", type);
    return adminRequest<AdminInquiryPage>(`/admin/inquiries?${query}`);
  },

  get: (id: number) => adminRequest<AdminInquiryDetail>(`/admin/inquiries/${id}`),

  /** 답변을 이어 쓴다. 같은 요청 ID로 다시 보내도 한 번만 저장된다. */
  async answer(id: number, payload: { clientRequestId: string; body: string }, files: File[]) {
    const csrf = (await (await sendRaw("/auth/csrf")).json()) as {
      token: string;
      headerName: string;
    };
    const form = new FormData();
    form.append("message", new Blob([JSON.stringify(payload)], { type: "application/json" }));
    files.forEach((file) => form.append("attachments", file, file.name));
    const response = await sendRaw(`/admin/inquiries/${id}/messages`, {
      method: "POST",
      headers: { [csrf.headerName]: csrf.token },
      body: form,
    });
    return (await response.json()) as AdminInquiryMessage;
  },

  changeStatus: (id: number, status: InquiryStatus, reason?: string) =>
    adminRequest<AdminInquirySummary>(`/admin/inquiries/${id}/status`, {
      method: "PUT",
      body: { status, reason },
    }),

  /** 첨부는 관리자 세션 쿠키가 필요해 내려받아 화면 안에서만 보여준다. */
  attachment: async (id: number, attachmentId: number) =>
    (await sendRaw(`/admin/inquiries/${id}/attachments/${attachmentId}`)).blob(),
};
