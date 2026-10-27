import { personalRequest } from "@/features/personal-api";

export type NotificationItem = {
  id: string;
  type: "FAVORITE_DEADLINE";
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  postingId: string;
  targetStatus: "AVAILABLE" | "CLOSED" | "DELETED" | "UNAVAILABLE";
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
