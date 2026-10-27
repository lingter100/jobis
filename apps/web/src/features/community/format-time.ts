const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/**
 * 글 작성 시각을 "방금 전 · 5분 전 · 3시간 전 · 2일 전"으로, 일주일이 지나면 날짜로 표시한다.
 * 렌더링 중 현재 시각을 읽지 않도록 기준 시각(now)을 받는다.
 */
export function formatRelativeTime(isoTime: string, now: number) {
  const createdAt = new Date(isoTime);
  const diff = now - createdAt.getTime();
  if (diff < MINUTE_MS) return "방금 전";
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}분 전`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}시간 전`;
  if (diff < 7 * DAY_MS) return `${Math.floor(diff / DAY_MS)}일 전`;
  return dateFormatter.format(createdAt);
}
