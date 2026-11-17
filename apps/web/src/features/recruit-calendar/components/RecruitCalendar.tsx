"use client";

import { cn } from "@/lib/utils";
import { useMemo, useState, useSyncExternalStore } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { useAuth } from "@/features/auth/components/AuthProvider";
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
/** bare: 다른 화면 안에 넣을 때 큰 제목과 옆 메뉴를 빼고 검색·필터·달력만 보인다. */
export function RecruitCalendar({ bare = false }: { bare?: boolean }) {
  const isClient = useIsClient();
  const today = useMemo(() => (isClient ? new Date() : null), [isClient]);

  const [viewMonth, setViewMonth] = useState<{ year: number; month: number } | null>(null);
  const [filters, setFilters] = useState<CalendarFilters>(INITIAL_CALENDAR_FILTERS);
  const router = useRouter();
  const auth = useAuth();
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

      <div className="hidden min-w-0 flex-1 bg-white text-[14px] text-[#1c1d22] md:block">
        <div className={cn("px-5 pt-4", bare && "hidden")}>
          <h1 className="text-[15px] leading-[1.4] font-[650]">
            내게 맞는
            <br />
            <strong className="font-[650]">채용공고</strong>
            <strong className="font-[650]">를 더 빠르게</strong>
          </h1>
          <p className="mt-1 text-[13px] leading-5 text-[#8a8c95]">
            관심 분야와 경험을 바탕으로
            <br />
            AI가 적합한 공고를 추천해드려요.
          </p>
        </div>
        {/* 검색·필터·단추를 한 줄에 둔다. 좁으면 아래로 넘긴다. */}
        <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#ececea] px-5 py-2.5">
          <label className="flex h-9 w-64 min-w-48 items-center gap-2 rounded-md border border-[#e2e2de] px-3 text-[#8a8c95] focus-within:border-[#1c1d22] hover:border-[#c9c9c4] focus-within:hover:border-[#1c1d22]">
            <Search aria-hidden className="size-4 shrink-0" />
            <input
              aria-label="기업명·직무·공고 검색"
              type="search"
              value={filters.keyword}
              onChange={(event) => updateFilters({ keyword: event.target.value })}
              placeholder="기업명, 직무명, 공고명을 검색해보세요."
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95]"
            />
          </label>
          <CalendarFilterBar
            filters={filters}
            schedule={schedule}
            onScheduleChange={setSchedule}
            onChange={updateFilters}
          />
          <div className="ml-auto flex items-center gap-2">
            <Link
              href={ROUTES.recommend}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold whitespace-nowrap hover:bg-[#f6f6f4]"
            >
              <Sparkles aria-hidden className="size-3.5 text-[#5c5e68]" />
              AI 맞춤 추천
            </Link>
            <button
              type="button"
              aria-pressed={filters.starredOnly}
              onClick={() => {
                // 관심 공고는 계정에 저장된다. 로그인하지 않았으면 빈 달력 대신 로그인 화면으로 보낸다.
                if (auth.status === "guest") router.push(ROUTES.auth);
                else updateFilters({ starredOnly: !filters.starredOnly });
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold whitespace-nowrap hover:bg-[#f6f6f4] aria-pressed:bg-[#f1f1ee]"
            >
              <Bookmark aria-hidden className="size-3.5 text-[#5c5e68]" />
              관심 공고만 보기
            </button>
          </div>
        </header>
        <div className={cn("grid", !bare && "xl:grid-cols-[208px_minmax(0,1fr)]")}>
          {!bare && <CalendarSidePanel />}
          <section aria-label="채용 일정" className="min-w-0">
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
              className="mx-5 my-3 inline-flex items-center gap-1 text-[13px] font-semibold text-[#5c5e68] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
            >
              전체 공고 보기 <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </section>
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
          ? "bg-[#fbeeea] px-5 py-2 text-[13px] text-[#b0452f]"
          : "px-5 py-2 text-[13px] text-[#8a8c95]"
      }
    >
      {state.status === "error" ? state.message : "채용공고를 불러오는 중입니다…"}
    </p>
  );
}
