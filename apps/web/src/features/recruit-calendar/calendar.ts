import type { JobPosting } from "@/features/job-posting/types";

export type CalendarEventType = "start" | "end" | "rolling";

export type CalendarEvent = {
  type: CalendarEventType;
  posting: JobPosting;
};

export const EVENT_LABEL: Record<CalendarEventType, string> = {
  start: "시",
  end: "끝",
  rolling: "수",
};

export const WEEKDAY_NAMES = ["SUN", "MON", "TUE", "WED", "THR", "FRI", "SAT"];
export const WEEKDAY_NAMES_KO = ["일", "월", "화", "수", "목", "금", "토"];

const kstDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** 한국 시간 기준 날짜 키 (YYYY-MM-DD) */
export function toDateKey(value: string | Date) {
  return kstDateFormatter.format(new Date(value));
}

/** 달력 칸 날짜 키. 달력 칸은 지역 시간이 아닌 날짜만 다루므로 UTC 기준으로 만든다. */
export function dayKey(date: Date) {
  return date.toISOString().slice(0, 10);
}

/** 해당 월을 덮는 주(일~토) 목록. 앞뒤 달의 날짜도 포함한다. */
export function buildMonthWeeks(year: number, month: number): Date[][] {
  const first = new Date(Date.UTC(year, month, 1));
  const last = new Date(Date.UTC(year, month + 1, 0));
  const start = new Date(first);
  start.setUTCDate(first.getUTCDate() - first.getUTCDay());

  const weeks: Date[][] = [];
  const cursor = new Date(start);
  while (cursor <= last) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i += 1) {
      week.push(new Date(cursor));
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

/**
 * 공고를 날짜별 일정으로 바꾼다.
 * 일반 공고는 시작일·마감일, 수시 공고는 시작일에만 표시한다.
 */
export function groupEventsByDate(postings: JobPosting[]) {
  const map = new Map<string, CalendarEvent[]>();
  const add = (key: string, event: CalendarEvent) => {
    map.set(key, [...(map.get(key) ?? []), event]);
  };
  for (const posting of postings) {
    if (posting.isRolling) {
      add(toDateKey(posting.startAt), { type: "rolling", posting });
      continue;
    }
    add(toDateKey(posting.startAt), { type: "start", posting });
    add(toDateKey(posting.endAt), { type: "end", posting });
  }
  return map;
}

/** 해당 월에 표시되는 일정 수 (모바일 이전·다음 달 건수) */
export function countEventsInMonth(
  events: Map<string, CalendarEvent[]>,
  year: number,
  month: number,
) {
  const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
  let count = 0;
  events.forEach((list, key) => {
    if (key.startsWith(prefix)) count += list.length;
  });
  return count;
}

export type CalendarFilters = {
  keyword: string;
  employmentType: string;
  companyType: string;
  category: string;
  excludeClosed: boolean;
};

export const INITIAL_CALENDAR_FILTERS: CalendarFilters = {
  keyword: "",
  employmentType: "",
  companyType: "",
  category: "",
  excludeClosed: false,
};

export function filterPostings(postings: JobPosting[], filters: CalendarFilters, now: number) {
  const keyword = filters.keyword.trim();
  return postings.filter((posting) => {
    if (keyword) {
      const text = [posting.companyName, posting.title, ...posting.positions.map((p) => p.name)];
      if (!text.join(" ").includes(keyword)) return false;
    }
    if (
      filters.employmentType &&
      !posting.employmentTypes.some((t) => t === filters.employmentType)
    ) {
      return false;
    }
    if (filters.companyType && posting.companyType !== filters.companyType) return false;
    if (filters.category && !posting.positions.some((p) => p.category === filters.category)) {
      return false;
    }
    if (filters.excludeClosed && new Date(posting.endAt).getTime() < now) return false;
    return true;
  });
}

/** 마감까지 남은 기간 문구 (모바일 날짜별 목록) */
export function formatRemaining(endAt: string, now: Date) {
  const endKey = toDateKey(endAt);
  if (endKey === toDateKey(now)) return "오늘 마감";
  const diff =
    new Date(`${endKey}T00:00:00Z`).getTime() - new Date(`${toDateKey(now)}T00:00:00Z`).getTime();
  const days = Math.round(diff / (24 * 60 * 60 * 1000));
  return days < 0 ? "마감" : `${days}일 남음`;
}
