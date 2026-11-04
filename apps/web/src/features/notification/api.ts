import { personalRequest } from "@/features/personal-api";

export type NotificationItem = {
  id: string;
  /** 즐겨찾기 공고 마감 | 문의 답변 등록 */
  type: "FAVORITE_DEADLINE" | "INQUIRY_ANSWERED";
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  /** 공고 알림만 있다 */
  postingId: string | null;
  /** 공고 알림만 있다 */
  targetStatus: "AVAILABLE" | "CLOSED" | "DELETED" | "UNAVAILABLE" | null;
  /** 문의 답변 알림만 있다 */
  inquiryId: number | null;
};
export type NotificationPage = { items: NotificationItem[]; unreadCount: number; total: number };

export const notificationApi = {
  list: (signal: AbortSignal, offset = 0) =>
    personalRequest<NotificationPage>(`/notifications?limit=50&offset=${offset}`, signal),
  read: (id: string, signal: AbortSignal) =>
    personalRequest<NotificationItem>(
      `/notifications/${encodeURIComponent(id)}/read`,
      signal,
      "PATCH",
    ),
};
