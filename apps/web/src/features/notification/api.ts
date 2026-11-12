import { personalRequest } from "@/features/personal-api";

export type NotificationItem = {
  id: string;
  /** 즐겨찾기 공고 마감 | 문의 답변 등록 | 내 커뮤니티 글의 새 댓글 (S15P31B103-291) */
  type: "FAVORITE_DEADLINE" | "INQUIRY_ANSWERED" | "COMMUNITY_COMMENT";
  title: string;
  message: string;
  createdAt: string;
  readAt: string | null;
  /** 공고 알림만 있다 */
  postingId: string | null;
  /** 공고 알림과 커뮤니티 댓글 알림에 있다. 댓글 알림은 AVAILABLE(글이 보임) | DELETED(숨김·삭제)다 */
  targetStatus: "AVAILABLE" | "CLOSED" | "DELETED" | "UNAVAILABLE" | null;
  /** 문의 답변 알림만 있다 */
  inquiryId: number | null;
  /** 커뮤니티 댓글 알림만 있다 */
  postId: number | null;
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
