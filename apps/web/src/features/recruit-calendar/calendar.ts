import { COMPANY_TYPES } from "@/features/job-posting/constants";
import type { JobPosition, JobPosting } from "@/features/job-posting/types";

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

/** 같은 날 일정은 대기업 → 공기업 → 중견기업 → 기타기업, 그 안에서 회사명 순으로 보여준다. */
const COMPANY_TYPE_ORDER = COMPANY_TYPES;

function compareEvents(a: CalendarEvent, b: CalendarEvent) {
  // 내가 추가한 일정은 공고가 많은 날에도 "더보기"에 묻히지 않게 맨 앞에 둔다
  const mine = (event: CalendarEvent) => (event.posting.tags?.includes("내 일정") ? 0 : 1);
  if (mine(a) !== mine(b)) return mine(a) - mine(b);
  const byType =
    COMPANY_TYPE_ORDER.indexOf(a.posting.companyType) -
    COMPANY_TYPE_ORDER.indexOf(b.posting.companyType);
  return byType || a.posting.companyName.localeCompare(b.posting.companyName, "ko");
}

/**
 * 공고를 날짜별 일정으로 바꾼다.
 * 일반 공고는 시작일·마감일, 수시 공고는 시작일에만 표시한다.
 * 여러 직무가 묶인 공고는 직무마다 시작·마감일이 달라서, 직무들의 서로 다른 시작일·마감일마다 한 번씩 표시한다.
 * (같은 날 같은 공고는 한 번만 나온다)
 */
export function groupEventsByDate(postings: JobPosting[]) {
  const map = new Map<string, CalendarEvent[]>();
  const add = (key: string, event: CalendarEvent) => {
    const list = map.get(key);
    if (list) list.push(event);
    else map.set(key, [event]);
  };
  for (const posting of postings) {
    if (posting.isRolling) {
      add(toDateKey(posting.startAt), { type: "rolling", posting });
      continue;
    }
    const starts = new Set([toDateKey(posting.startAt)]);
    const ends = new Set([toDateKey(posting.endAt)]);
    for (const position of posting.positions) {
      if (position.startAt) starts.add(toDateKey(position.startAt));
      if (position.endAt && !position.isRolling) ends.add(toDateKey(position.endAt));
    }
    starts.forEach((key) => add(key, { type: "start", posting }));
    ends.forEach((key) => add(key, { type: "end", posting }));
  }
  map.forEach((events) => events.sort(compareEvents));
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
  /** 즐겨찾기한 공고만 보기 */
  starredOnly: boolean;
};

export const INITIAL_CALENDAR_FILTERS: CalendarFilters = {
  keyword: "",
  employmentType: "",
  companyType: "",
  category: "",
  excludeClosed: false,
  starredOnly: false,
};

export function filterPostings(
  postings: JobPosting[],
  filters: CalendarFilters,
  now: number,
  starred: Set<string> = new Set(),
) {
  const keyword = filters.keyword.trim();
  return postings.flatMap((posting) => {
    // 직무 분류는 직무를 먼저 거른 뒤(narrowPositions) 남은 직무가 없으면 빠진다
    const narrowed = narrowPositions(posting, filters);
    return narrowed && matchesPosting(narrowed, filters, keyword, now, starred) ? [narrowed] : [];
  });
}

/** 직무가 직무 분류·고용 형태 필터에 맞는지. 직무별 고용 형태가 없는 예전 응답은 공고 단위 판단을 따른다 */
function positionMatches(position: JobPosition, filters: CalendarFilters) {
  if (filters.category && position.category !== filters.category) return false;
  if (
    filters.employmentType &&
    position.employmentTypes &&
    !position.employmentTypes.some((t) => t === filters.employmentType)
  ) {
    return false;
  }
  return true;
}

/**
 * 여러 직무를 묶은 공고에서 필터에 맞는 직무만 남긴다.
 * 신입 필터에서 같은 회사의 경력 직무까지 보이지 않게 하고, 달력 날짜도 남은 직무의 접수기간으로 맞춘다.
 */
function narrowPositions(posting: JobPosting, filters: CalendarFilters): JobPosting | null {
  if (!filters.category && !filters.employmentType) return posting;
  const positions = posting.positions.filter((p) => positionMatches(p, filters));
  if (positions.length === 0) return null;
  if (positions.length === posting.positions.length) return posting;
  // ISO 8601(+09:00) 문자열이라 사전순이 시간순이다
  const starts = positions.flatMap((p) => (p.startAt ? [p.startAt] : [])).sort();
  const ends = positions.flatMap((p) => (p.endAt && !p.isRolling ? [p.endAt] : [])).sort();
  const types = new Set(positions.flatMap((p) => p.employmentTypes ?? posting.employmentTypes));
  return {
    ...posting,
    positions,
    employmentTypes: posting.employmentTypes.filter((t) => types.has(t)),
    // 수시 묶음은 가장 최근 직무 날짜에 보인다
    startAt: (posting.isRolling ? starts.at(-1) : starts[0]) ?? posting.startAt,
    endAt: ends.at(-1) ?? posting.endAt,
  };
}

function matchesPosting(
  posting: JobPosting,
  filters: CalendarFilters,
  keyword: string,
  now: number,
  starred: Set<string>,
): boolean {
  if (filters.starredOnly && !starred.has(posting.id)) return false;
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
  // 수시 공고는 마감일이 없어 endAt으로 마감 여부를 알 수 없다
  if (filters.excludeClosed && !posting.isRolling && new Date(posting.endAt).getTime() < now) {
    return false;
  }
  return true;
}

/** 마감까지 남은 기간 문구 (모바일 날짜별 목록) */
export function formatRemaining(endAt: string, now: Date, isRolling = false) {
  if (isRolling) return "수시채용";
  const endKey = toDateKey(endAt);
  if (endKey === toDateKey(now)) return "오늘 마감";
  const diff =
    new Date(`${endKey}T00:00:00Z`).getTime() - new Date(`${toDateKey(now)}T00:00:00Z`).getTime();
  const days = Math.round(diff / (24 * 60 * 60 * 1000));
  return days < 0 ? "마감" : `${days}일 남음`;
}
