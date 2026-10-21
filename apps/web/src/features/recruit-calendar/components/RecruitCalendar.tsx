"use client";

import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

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
import { CalendarFilterBar } from "@/features/recruit-calendar/components/CalendarFilterBar";
import { CalendarMonthView } from "@/features/recruit-calendar/components/CalendarMonthView";
import { CalendarSidePanel } from "@/features/recruit-calendar/components/CalendarSidePanel";
import { JobPostingDialog } from "@/features/recruit-calendar/components/JobPostingDialog";
import { MobileRecruitCalendar } from "@/features/recruit-calendar/components/MobileRecruitCalendar";
import { toJobPosting, useCustomSchedules } from "@/features/recruit-calendar/custom-schedules";
import { toggleStarred, useStarredPostings } from "@/features/recruit-calendar/starred";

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
  const starred = useStarredPostings();
  const [openPostingId, setOpenPostingId] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [visibleWeeks, setVisibleWeeks] = useState<Set<number>>(() => new Set());

  const fetched = useJobPostings();
  const customSchedules = useCustomSchedules();
  const allPostings = useMemo(
    () => [
      ...(fetched.status === "ready" ? fetched.data.items : []),
      ...customSchedules.map(toJobPosting),
    ],
    [fetched, customSchedules],
  );
  const postings = useMemo(
    () => (today ? filterPostings(allPostings, filters, today.getTime(), starred) : []),
    [allPostings, filters, today, starred],
  );
  const eventsByDate = useMemo(() => groupEventsByDate(postings), [postings]);

  const handleVisibleWeeksChange = useCallback((weeks: Set<number>) => setVisibleWeeks(weeks), []);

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

  const toggleStar = toggleStarred;

  // 공고 창의 이전·다음 이동 순서: 필터를 통과한 공고 목록 순서
  const openIndex = postings.findIndex((posting) => posting.id === openPostingId);

  return (
    <>
      {fetched.status !== "ready" && <FetchNotice state={fetched} />}

      {/* PC */}
      <div className="hidden h-[calc(100dvh-52px)] flex-col md:flex">
        <CalendarFilterBar filters={filters} onChange={updateFilters} todayKey={todayKey} />
        <div className="flex min-h-0 flex-1">
          {panelOpen && (
            <CalendarSidePanel
              monthLabel={monthLabel}
              month={month}
              weeks={weeks}
              visibleWeeks={visibleWeeks}
              todayKey={todayKey}
              onPrev={() => moveMonth(-1)}
              onNext={() => moveMonth(1)}
            />
          )}
          <CalendarMonthView
            monthLabel={monthLabel}
            month={month}
            weeks={weeks}
            eventsByDate={eventsByDate}
            todayKey={todayKey}
            starred={starred}
            panelOpen={panelOpen}
            onTogglePanel={() => setPanelOpen(!panelOpen)}
            onPrev={() => moveMonth(-1)}
            onNext={() => moveMonth(1)}
            onToggleStar={toggleStar}
            onOpenPosting={setOpenPostingId}
            onVisibleWeeksChange={handleVisibleWeeksChange}
          />
        </div>
        <JobPostingDialog
          posting={postings[openIndex]}
          prev={openIndex > 0 ? postings[openIndex - 1] : undefined}
          next={openIndex >= 0 ? postings[openIndex + 1] : undefined}
          isStarred={openPostingId !== null && starred.has(openPostingId)}
          onToggleStar={toggleStar}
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
