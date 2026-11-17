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

const kstDayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 한국 날짜 기준으로 마감일까지 남은 날 수 (10/20에 10/27 마감이면 D-7). 남은 시간을 올림하면 하루가 늘어난다. */
export function formatDday(endAt: string, now: Date = new Date()) {
  if (new Date(endAt).getTime() < now.getTime()) return "마감";
  const day = (date: Date) => new Date(`${kstDayFormatter.format(date)}T00:00:00Z`).getTime();
  const days = Math.round((day(new Date(endAt)) - day(now)) / DAY_MS);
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

/** 2026년 10월 26일 23:59. 화면의 날짜·시각은 이 꼴로 통일한다. */
export function formatDateTime(iso: string | number) {
  const parts = Object.fromEntries(
    dateTimeFormatter.formatToParts(new Date(iso)).map((part) => [part.type, part.value]),
  );
  return `${parts.year}년 ${parts.month} ${parts.day}일 ${parts.hour}:${parts.minute}`;
}

/** 2026년 10월 26일 */
export function formatDate(iso: string | number) {
  return formatDateTime(iso).replace(/ \d{2}:\d{2}$/, "");
}

/** 10월 26일 (연도를 생략해도 되는 좁은 자리) */
export function formatMonthDay(iso: string | number) {
  return formatDate(iso).replace(/^\d+년 /, "");
}

/** 23:59 */
export function formatTime(iso: string | number) {
  return formatDateTime(iso).slice(-5);
}

/** 시각 없이 날짜만 적힌 값(2026-10-26, 20261026)을 2026년 10월 26일로. 형식이 다르면 그대로 돌려준다. */
export function formatDateKey(value: string) {
  const match = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(value);
  return match ? `${match[1]}년 ${Number(match[2])}월 ${Number(match[3])}일` : value;
}

/** ~10월 26일 23:59 */
export function formatShortDeadline(iso: string) {
  const full = formatDateTime(iso);
  return `~${full.replace(/^\d+년 /, "")}`;
}
