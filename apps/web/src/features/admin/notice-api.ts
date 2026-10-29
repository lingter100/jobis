import { adminRequest } from "@/features/admin/api";

export type AdminNoticeStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED";

export type AdminNoticeSummary = {
  id: number;
  title: string;
  pinned: boolean;
  status: AdminNoticeStatus;
  publishedAt: string | null;
  updatedAt: string;
};

export type AdminNoticeDetail = AdminNoticeSummary & {
  body: string;
  createdAt: string;
};

export type AdminNoticePage = {
  items: AdminNoticeSummary[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type NoticeInput = {
  title: string;
  body: string;
  pinned: boolean;
};

export const NOTICE_STATUS_LABEL: Record<AdminNoticeStatus, string> = {
  DRAFT: "작성 중",
  SCHEDULED: "예약",
  PUBLISHED: "게시 중",
};

export const adminNoticeApi = {
  list: (page: number) => adminRequest<AdminNoticePage>(`/admin/notices?page=${page}&size=20`),
  get: (id: number) => adminRequest<AdminNoticeDetail>(`/admin/notices/${id}`),
  create: (input: NoticeInput) =>
    adminRequest<AdminNoticeDetail>("/admin/notices", { method: "POST", body: input }),
  update: (id: number, input: NoticeInput) =>
    adminRequest<AdminNoticeDetail>(`/admin/notices/${id}`, { method: "PUT", body: input }),
  /** publishAt을 비우면 지금 게시한다. */
  publish: (id: number, publishAt?: string) =>
    adminRequest<AdminNoticeDetail>(`/admin/notices/${id}/publish`, {
      method: "POST",
      body: publishAt ? { publishAt } : undefined,
    }),
  unpublish: (id: number) =>
    adminRequest<AdminNoticeDetail>(`/admin/notices/${id}/unpublish`, { method: "POST" }),
};
