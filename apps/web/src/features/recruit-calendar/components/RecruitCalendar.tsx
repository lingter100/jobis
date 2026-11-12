"use client";

import { useMemo, useState, useSyncExternalStore } from "react";

import Link from "next/link";
import { ArrowRight, Bookmark, Search, Sparkles } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useJobPostings } from "@/features/job-posting/api";
import {
  INITIAL_CALENDAR_FILTERS,
  buildMonthWeeks,
  countEventsInMonth,
  filterPostings,
  groupEventsByDate,
  toDateKey,
  type CalendarFilters,
} from "@/features/recruit-calendar/calendar";
import {
  CalendarFilterBar,
  type ScheduleFilter,
} from "@/features/recruit-calendar/components/CalendarFilterBar";
import { CalendarMonthView } from "@/features/recruit-calendar/components/CalendarMonthView";
import { CalendarSidePanel } from "@/features/recruit-calendar/components/CalendarSidePanel";
import { JobPostingDialog } from "@/features/recruit-calendar/components/JobPostingDialog";
import { MobileRecruitCalendar } from "@/features/recruit-calendar/components/MobileRecruitCalendar";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";

const noopSubscribe = () => () => {};

/**
 * 오늘 날짜는 브라우저에서만 정한다.
 * 정적 빌드 시점의 날짜로 그리면 실제 접속일과 달라지므로, 서버 렌더링에서는 달력을 비워 둔다.
 */
function useIsClient() {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** 채용달력. PC(768px 이상)와 모바일의 화면 구성이 다르며 필터·월·일정 데이터는 공유한다. */
export function RecruitCalendar() {
  const isClient = useIsClient();
  const today = useMemo(() => (isClient ? new Date() : null), [isClient]);

  const [viewMonth, setViewMonth] = useState<{ year: number; month: number } | null>(null);
  const [filters, setFilters] = useState<CalendarFilters>(INITIAL_CALENDAR_FILTERS);
  const favorites = useFavorites();
  const starred = favorites.ids;
  const [openPostingId, setOpenPostingId] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<ScheduleFilter>("");

  const fetched = useJobPostings();
  const allPostings = useMemo(
    () => (fetched.status === "ready" ? fetched.data.items : []),
    [fetched],
  );
  const postings = useMemo(
    () => (today ? filterPostings(allPostings, filters, today.getTime(), starred) : []),
    [allPostings, filters, today, starred],
  );
  const eventsByDate = useMemo(() => groupEventsByDate(postings), [postings]);

  const desktopEvents = useMemo(() => {
    if (!schedule) return eventsByDate;
    return new Map(
      Array.from(eventsByDate, ([date, events]) => [
        date,
        events.filter((event) => event.type === schedule),
      ]),
    );
  }, [eventsByDate, schedule]);

  if (!today) return <div className="flex-1" />;

  const todayKey = toDateKey(today);
  const [todayYear, todayMonth] = todayKey.split("-").map(Number);
  const { year, month } = viewMonth ?? { year: todayYear, month: todayMonth - 1 };
  const weeks = buildMonthWeeks(year, month);
  const monthLabel = `${year}.${String(month + 1).padStart(2, "0")}`;

  const moveMonth = (offset: number) => {
    const next = new Date(Date.UTC(year, month + offset, 1));
    setViewMonth({ year: next.getUTCFullYear(), month: next.getUTCMonth() });
    setSelectedDayKey(null);
  };
  const shift = (offset: number) => {
    const date = new Date(Date.UTC(year, month + offset, 1));
    return countEventsInMonth(eventsByDate, date.getUTCFullYear(), date.getUTCMonth());
  };

  const updateFilters = (patch: Partial<CalendarFilters>) =>
    setFilters((prev) => ({ ...prev, ...patch }));

  // 공고 창의 이전·다음 이동 순서: 필터를 통과한 공고 목록 순서
  const openIndex = postings.findIndex((posting) => posting.id === openPostingId);

  return (
    <>
      {fetched.status !== "ready" && <FetchNotice state={fetched} />}
      <FavoritesNotice />

      <div className="relative isolate hidden flex-1 overflow-hidden bg-[#f1f5f8] text-foreground [--calendar-blue-hover:#365e7d] [--calendar-blue:#426f91] [--calendar-brand:#5187ad] [--calendar-wash:#e1ebf3] md:block">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-96 overflow-hidden bg-[radial-gradient(ellipse_at_top_right,var(--calendar-wash),transparent_72%)]"
        >
          <div className="absolute -top-44 -right-28 h-[31rem] w-[57rem] -rotate-[24deg] rounded-[48%] border-[4.5rem] border-white/45" />
          <div className="absolute -top-28 -right-72 h-[27rem] w-[55rem] -rotate-[30deg] rounded-[46%] border-[3rem] border-[var(--calendar-brand)]/20" />
        </div>
        <div className="mx-auto max-w-[1800px] px-5 pb-10 lg:px-8">
          <header className="flex flex-wrap items-center gap-x-8 gap-y-5 px-2 py-8 xl:flex-nowrap xl:px-5">
            <div className="shrink-0">
              <h1 className="text-[30px] leading-[1.23] tracking-tight lg:text-[34px]">
                내게 맞는
                <br />
                <strong className="font-bold text-[var(--calendar-blue)]">채용공고</strong>
                <strong className="font-bold">를 더 빠르게</strong>
              </h1>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">
                관심 분야와 경험을 바탕으로
                <br />
                AI가 적합한 공고를 추천해드려요.
              </p>
            </div>
            <label className="flex h-14 min-w-64 flex-1 items-center gap-3 rounded-full border border-input bg-white/80 px-5 shadow-sm focus-within:ring-2 focus-within:ring-[var(--calendar-brand)]">
              <Search aria-hidden className="size-5 shrink-0 text-[var(--calendar-blue)]" />
              <input
                aria-label="기업명·직무·공고 검색"
                type="search"
                value={filters.keyword}
                onChange={(event) => updateFilters({ keyword: event.target.value })}
                placeholder="기업명, 직무명, 공고명을 검색해보세요."
                className="min-w-0 flex-1 bg-transparent text-sm outline-none lg:text-base"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={ROUTES.recommend}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white bg-white/75 px-4 text-sm font-semibold text-[var(--calendar-blue)] shadow-sm hover:bg-white"
              >
                <Sparkles aria-hidden className="size-4" />
                AI 맞춤 추천
              </Link>
              <button
                type="button"
                aria-pressed={filters.starredOnly}
                onClick={() => updateFilters({ starredOnly: !filters.starredOnly })}
                className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white bg-white/75 px-4 text-sm font-semibold text-[var(--calendar-blue)] shadow-sm hover:bg-white aria-pressed:border-[var(--calendar-blue)] aria-pressed:bg-[var(--calendar-blue)] aria-pressed:text-primary-foreground"
              >
                <Bookmark aria-hidden className="size-4" />
                관심 공고
              </button>
            </div>
          </header>
          <div className="grid gap-4 xl:grid-cols-[208px_minmax(0,1fr)]">
            <CalendarSidePanel />
            <section aria-label="채용 일정" className="min-w-0 space-y-4">
              <CalendarFilterBar
                filters={filters}
                schedule={schedule}
                onScheduleChange={setSchedule}
                onChange={updateFilters}
              />
              <CalendarMonthView
                monthLabel={monthLabel}
                month={month}
                weeks={weeks}
                eventsByDate={desktopEvents}
                todayKey={todayKey}
                onToday={() => {
                  setViewMonth(null);
                  setSelectedDayKey(null);
                }}
                onPrev={() => moveMonth(-1)}
                onNext={() => moveMonth(1)}
                onOpenPosting={setOpenPostingId}
              />
              <Link
                href={ROUTES.jobs}
                className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--calendar-blue)] hover:underline"
              >
                전체 공고 보기 <ArrowRight aria-hidden className="size-4" />
              </Link>
            </section>
          </div>
        </div>
        <JobPostingDialog
          posting={postings[openIndex]}
          prev={openIndex > 0 ? postings[openIndex - 1] : undefined}
          next={openIndex >= 0 ? postings[openIndex + 1] : undefined}
          onNavigate={setOpenPostingId}
          onClose={() => setOpenPostingId(null)}
        />
      </div>

      {/* 모바일 */}
      <div className="md:hidden">
        <MobileRecruitCalendar
          monthLabel={monthLabel}
          month={month}
          weeks={weeks}
          eventsByDate={eventsByDate}
          prevCount={shift(-1)}
          nextCount={shift(1)}
          today={today}
          todayKey={todayKey}
          filters={filters}
          selectedKey={selectedDayKey}
          onChangeFilters={updateFilters}
          onPrev={() => moveMonth(-1)}
          onNext={() => moveMonth(1)}
          onSelectDay={setSelectedDayKey}
        />
      </div>
    </>
  );
}

/** 공고를 불러오는 중이거나 실패했을 때 달력 위에 띄우는 안내 */
function FetchNotice({
  state,
}: {
  state: { status: "loading" } | { status: "error"; message: string };
}) {
  return (
    <p
      role={state.status === "error" ? "alert" : "status"}
      className={
        state.status === "error"
          ? "bg-destructive/10 px-4 py-2 text-center text-sm text-destructive"
          : "bg-accent px-4 py-2 text-center text-sm text-primary"
      }
    >
      {state.status === "error" ? state.message : "채용공고를 불러오는 중입니다…"}
    </p>
  );
}
