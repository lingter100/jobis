"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";

import { WEEKDAY_NAMES_KO, dayKey, type CalendarEvent } from "@/features/recruit-calendar/calendar";
import { EventBadge } from "@/features/recruit-calendar/components/EventBadge";
import { cn } from "@/lib/utils";

/** 칸마다 처음에 보여 줄 일정 수. 수집 첫날처럼 하루에 수백 건이 몰려도 달력이 늘어지지 않게 한다. */
const MAX_VISIBLE_EVENTS = 5;

type CalendarMonthViewProps = {
  monthLabel: string;
  month: number;
  weeks: Date[][];
  eventsByDate: Map<string, CalendarEvent[]>;
  todayKey: string;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onOpenPosting: (postingId: string) => void;
  onVisibleWeeksChange: (weeks: Set<number>) => void;
};

/** PC 월 달력: 월 이동 + 요일(고정) + 주 단위 행. 칸마다 시작·마감·수시 공고를 보여준다. */
export function CalendarMonthView({
  monthLabel,
  month,
  weeks,
  eventsByDate,
  todayKey,
  panelOpen,
  onTogglePanel,
  onPrev,
  onNext,
  onToday,
  onOpenPosting,
  onVisibleWeeksChange,
}: CalendarMonthViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [dayQuery, setDayQuery] = useState("");
  const [dayType, setDayType] = useState<CalendarEvent["type"] | "all">("all");
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const openingPosting = useRef(false);
  const selectedEvents = selectedDate ? (eventsByDate.get(selectedDate) ?? []) : [];
  const visibleDayEvents = selectedEvents.filter(
    (event) =>
      (dayType === "all" || event.type === dayType) &&
      `${event.posting.companyName} ${event.posting.title}`
        .toLocaleLowerCase("ko-KR")
        .includes(dayQuery.trim().toLocaleLowerCase("ko-KR")),
  );

  // 본문에 보이는 주를 왼쪽 미니 달력에 표시하기 위해 주 행의 노출 여부를 추적한다.
  useEffect(() => {
    const visible = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.week);
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
        onVisibleWeeksChange(new Set(visible));
      },
      { root: scrollRef.current, threshold: 0.3 },
    );
    rowRefs.current.forEach((row) => row && observer.observe(row));
    return () => observer.disconnect();
  }, [weeks, onVisibleWeeksChange]);

  return (
    <>
      <div ref={scrollRef} className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-10 border-b border-[#ddd] bg-[#f8fafc]">
          <div className="relative flex h-14 items-center justify-center gap-6">
            <button
              type="button"
              aria-label={panelOpen ? "미니 캘린더 닫기" : "미니 캘린더 열기"}
              onClick={onTogglePanel}
              className="absolute left-2 hidden size-8 items-center justify-center text-[#999] xl:flex"
            >
              {panelOpen ? (
                <PanelLeftClose aria-hidden className="size-5" />
              ) : (
                <PanelLeftOpen aria-hidden className="size-5" />
              )}
            </button>
            <button
              type="button"
              aria-label="이전 달"
              onClick={onPrev}
              className="flex size-10 items-center justify-center rounded-lg hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ChevronLeft aria-hidden className="size-6 text-[#555]" />
            </button>
            <strong className="text-[28px] leading-none font-bold text-primary">
              {monthLabel}
            </strong>
            <button
              type="button"
              aria-label="다음 달"
              onClick={onNext}
              className="flex size-10 items-center justify-center rounded-lg hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
            >
              <ChevronRight aria-hidden className="size-6 text-[#555]" />
            </button>
            <button
              type="button"
              onClick={() => {
                onToday();
                scrollRef.current?.scrollTo({ top: 0 });
              }}
              className="absolute right-3 rounded-lg border border-[#d8e2eb] bg-white px-3 py-2 text-sm font-medium text-[#475467] hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
            >
              오늘
            </button>
          </div>
          <div className="grid grid-cols-7 bg-white text-center text-[15px] text-[#555]">
            {WEEKDAY_NAMES_KO.map((name) => (
              <abbr key={name} title={name} className="py-1 no-underline">
                {name}
              </abbr>
            ))}
          </div>
        </div>

        <div>
          {weeks.map((week, weekIndex) => (
            <div
              key={dayKey(week[0])}
              ref={(element) => {
                rowRefs.current[weekIndex] = element;
              }}
              data-week={weekIndex}
              className="grid min-h-[160px] grid-cols-7 border-b border-[#eee]"
            >
              {week.map((date) => {
                const key = dayKey(date);
                const events = eventsByDate.get(key) ?? [];
                const inMonth = date.getUTCMonth() === month;
                const isToday = key === todayKey;
                const visibleEvents = events.slice(0, MAX_VISIBLE_EVENTS);
                const hiddenCount = events.length - visibleEvents.length;

                return (
                  <div
                    key={key}
                    className={cn(
                      "flex min-w-0 flex-col border-r border-[#e9eef3] last:border-r-0",
                      !inMonth && "bg-[#fafbfd]",
                      isToday && "bg-[#f1f7fb]",
                    )}
                  >
                    <time
                      dateTime={key}
                      aria-current={isToday ? "date" : undefined}
                      className={cn(
                        "border-b border-[#f2f2f2] py-1 text-center text-[15px]",
                        inMonth ? "text-[#555]" : "text-[#bbb]",
                        isToday && "bg-primary font-bold text-white",
                      )}
                    >
                      {date.getUTCDate()}
                    </time>
                    <ul className={cn("flex flex-col py-1", !inMonth && "opacity-50")}>
                      {visibleEvents.map((event) => {
                        return (
                          <li
                            key={`${event.type}-${event.posting.id}`}
                            className="group relative flex h-8 items-center"
                          >
                            <button
                              type="button"
                              onClick={() => onOpenPosting(event.posting.id)}
                              title={`${event.posting.companyName} · ${event.posting.title}`}
                              aria-label={`${event.type === "start" ? "접수 시작" : event.type === "end" ? "접수 마감" : "수시 채용"}: ${event.posting.companyName}, ${event.posting.title}`}
                              className="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-7 pl-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
                            >
                              <EventBadge type={event.type} />
                              <span className="truncate text-sm text-[#333]">
                                {event.posting.companyName}
                              </span>
                            </button>
                            <div className="absolute right-1">
                              <FavoriteButton
                                postingId={event.posting.id}
                                compact
                                className="size-5 min-h-5 border-0 p-0"
                              />
                            </div>
                          </li>
                        );
                      })}
                      {hiddenCount > 0 && (
                        <li>
                          <button
                            type="button"
                            aria-haspopup="dialog"
                            aria-label={`${key} 일정 ${events.length}개 전체 보기`}
                            onClick={(event) => {
                              returnFocus.current = event.currentTarget;
                              openingPosting.current = false;
                              setDayQuery("");
                              setDayType("all");
                              setSelectedDate(key);
                            }}
                            className="w-full px-1.5 py-1 text-left text-[13px] text-primary hover:bg-accent"
                          >
                            {`+${hiddenCount}개 더보기`}
                          </button>
                        </li>
                      )}
                    </ul>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <Sheet
        open={selectedDate !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedDate(null);
        }}
      >
        <SheetContent
          className="w-full gap-0 sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!openingPosting.current) returnFocus.current?.focus();
            openingPosting.current = false;
          }}
        >
          <div className="border-b border-[#e1e7ed] px-6 py-5 pr-12">
            <SheetTitle>{selectedDate?.replaceAll("-", ".")} 채용 일정</SheetTitle>
            <SheetDescription className="mt-1">
              총 {selectedEvents.length}개 일정 · 공고를 선택하면 상세 내용을 볼 수 있어요.
            </SheetDescription>
          </div>
          <div className="space-y-3 border-b border-[#e1e7ed] bg-[#f8fafc] px-5 py-4">
            <label className="flex min-h-11 items-center gap-2 rounded-lg border border-[#d8e2eb] bg-white px-3 focus-within:border-primary">
              <Search aria-hidden className="size-4 text-[#82909f]" />
              <input
                type="search"
                aria-label="선택한 날짜의 공고 검색"
                placeholder="기업명이나 공고 제목 검색"
                value={dayQuery}
                onChange={(event) => setDayQuery(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              />
            </label>
            <div role="group" aria-label="날짜별 일정 종류" className="flex flex-wrap gap-2">
              {(
                [
                  ["all", "전체"],
                  ["start", "접수 시작"],
                  ["end", "접수 마감"],
                  ["rolling", "수시"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={dayType === value}
                  onClick={() => setDayType(value)}
                  className={cn(
                    "min-h-9 rounded-full border px-3 text-xs font-medium focus-visible:outline-2 focus-visible:outline-primary",
                    dayType === value
                      ? "border-primary bg-primary text-white"
                      : "border-[#d8e2eb] bg-white text-[#526273] hover:bg-accent",
                  )}
                >
                  {label}{" "}
                  {value === "all"
                    ? selectedEvents.length
                    : selectedEvents.filter((event) => event.type === value).length}
                </button>
              ))}
            </div>
            <p role="status" className="text-xs text-[#667085]">
              {visibleDayEvents.length}개 일정 표시
            </p>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {visibleDayEvents.length === 0 && (
              <li className="px-4 py-12 text-center text-sm leading-6 text-[#667085]">
                조건에 맞는 일정이 없습니다.
                <br />
                검색어나 일정 종류를 바꿔 주세요.
              </li>
            )}
            {visibleDayEvents.map((event) => (
              <li
                key={`${event.type}-${event.posting.id}`}
                className="flex items-center gap-2 border-b border-[#edf1f5] last:border-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    openingPosting.current = true;
                    setSelectedDate(null);
                    onOpenPosting(event.posting.id);
                  }}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-lg py-4 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <EventBadge type={event.type} className="mt-1" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#243746]">
                      {event.posting.companyName}
                    </span>
                    <span className="mt-1 block text-sm leading-5 text-[#667085]">
                      {event.posting.title}
                    </span>
                  </span>
                </button>
                <FavoriteButton postingId={event.posting.id} compact />
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
