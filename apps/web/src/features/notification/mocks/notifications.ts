/**
 * 알림 확인용 더미 데이터. 알림 API 연동 시 제거한다.
 * companies는 더미 공고의 기업명을 쓴다.
 */
export type NotificationItem = {
  id: string;
  category: "맞춤 공고" | "관심 기업" | "자소서";
  message: string;
  detail: string;
  createdAt: string;
};

export const MOCK_NOTIFICATIONS: NotificationItem[] = [
  {
    id: "n1",
    category: "맞춤 공고",
    message: "아직 확인하지 않은 맞춤 공고들이 남아있어요.",
    detail: "한빛전자, 누리금융 외 1개",
    createdAt: "2026-10-13T09:12:00+09:00",
  },
  {
    id: "n2",
    category: "관심 기업",
    message: "관심 기업의 새 공고가 시작됐어요.",
    detail: "잡이스테크",
    createdAt: "2026-10-09T09:12:00+09:00",
  },
  {
    id: "n3",
    category: "자소서",
    message: "작성 중인 자소서의 마감이 다가와요.",
    detail: "누리금융 · 2026년 제2차 신입직원 채용",
    createdAt: "2026-10-08T09:11:00+09:00",
  },
];
