const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 마감까지 남은 기간 표시. 화면 확인 단계에서는 빌드 시점과 무관하게 같은 결과가 나오도록
 * 기준 시각을 인자로 받는다.
 */
export function formatDeadline(endAt: string, now: Date = new Date()) {
  const diff = new Date(endAt).getTime() - now.getTime();
  if (diff <= 0) return "마감";
  const days = Math.floor(diff / DAY_MS);
  if (days === 0) return `${Math.max(1, Math.floor(diff / (60 * 60 * 1000)))}시간 남음`;
  return `${days}일 남음`;
}

export function formatDday(endAt: string, now: Date = new Date()) {
  const days = Math.ceil((new Date(endAt).getTime() - now.getTime()) / DAY_MS);
  if (days < 0) return "마감";
  return days === 0 ? "D-day" : `D-${days}`;
}

const dateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** 2026년 10월 26일 23:59 */
export function formatDateTime(iso: string) {
  const parts = Object.fromEntries(
    dateTimeFormatter.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return `${parts.year}년 ${parts.month} ${parts.day}일 ${parts.hour}:${parts.minute}`;
}

/** ~10월 26일 23:59 */
export function formatShortDeadline(iso: string) {
  const full = formatDateTime(iso);
  return `~${full.replace(/^\d+년 /, "")}`;
}
