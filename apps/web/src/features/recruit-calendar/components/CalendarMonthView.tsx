"use client";

import { useMemo, useRef, useState } from "react";
import { Building2, CalendarDays, ChevronLeft, ChevronRight, List, Search } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";

import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import {
  WEEKDAY_NAMES,
  WEEKDAY_NAMES_KO,
  dayKey,
  type CalendarEvent,
} from "@/features/recruit-calendar/calendar";
import { EventBadge } from "@/features/recruit-calendar/components/EventBadge";
import { cn } from "@/lib/utils";

/** 칸마다 처음에 보여 줄 일정 수. 수집 첫날처럼 하루에 수백 건이 몰려도 달력이 늘어지지 않게 한다. */
const MAX_VISIBLE_EVENTS = 3;

type CalendarMonthViewProps = {
  monthLabel: string;
  month: number;
  weeks: Date[][];
  eventsByDate: Map<string, CalendarEvent[]>;
  todayKey: string;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onOpenPosting: (postingId: string) => void;
};

/** PC 월 달력: 월 이동 + 요일(고정) + 주 단위 행. 칸마다 시작·마감·수시 공고를 보여준다. */
export function CalendarMonthView({
  monthLabel,
  month,
  weeks,
  eventsByDate,
  todayKey,
  onPrev,
  onNext,
  onToday,
  onOpenPosting,
}: CalendarMonthViewProps) {
  const [view, setView] = useState<"calendar" | "list" | "company">("calendar");
  const [listLimit, setListLimit] = useState(30);
  const monthEvents = useMemo(() => {
    if (view === "calendar") return [];
    const rows = [...eventsByDate.entries()]
      .filter(([date]) => date.startsWith(monthLabel.replace(".", "-")))
      .sort(([left], [right]) => left.localeCompare(right))
      .flatMap(([date, events]) => events.map((event) => ({ date, event })));
    if (view === "company") {
      rows.sort((left, right) =>
        left.event.posting.companyName.localeCompare(right.event.posting.companyName, "ko"),
      );
    }
    return rows;
  }, [eventsByDate, monthLabel, view]);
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

  return (
    <>
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              aria-label="이전 달"
              onClick={() => {
                setListLimit(30);
                onPrev();
              }}
              className="grid size-9 place-items-center rounded-full hover:bg-white/80"
            >
              <ChevronLeft aria-hidden className="size-5" />
            </button>
            <strong className="text-[30px] leading-none font-bold tracking-tight text-[var(--calendar-blue)] lg:text-[34px]">
              {monthLabel}
            </strong>
            <button
              type="button"
              aria-label="다음 달"
              onClick={() => {
                setListLimit(30);
                onNext();
              }}
              className="grid size-9 place-items-center rounded-full hover:bg-white/80"
            >
              <ChevronRight aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setListLimit(30);
                onToday();
              }}
              className="inline-flex h-9 items-center gap-2 rounded-full border border-input bg-white/50 px-3 text-sm font-medium hover:bg-white"
            >
              <CalendarDays aria-hidden className="size-4" /> 오늘
            </button>
          </div>
          <div
            role="group"
            aria-label="일정 보기 방식"
            className="flex rounded-full border border-border bg-white/60 p-0.5"
          >
            {(
              [
                ["calendar", "캘린더", CalendarDays],
                ["list", "리스트", List],
                ["company", "기업별", Building2],
              ] as const
            ).map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => {
                  setView(value);
                  setListLimit(30);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium hover:bg-white aria-pressed:bg-[var(--calendar-blue)] aria-pressed:text-primary-foreground lg:px-4"
              >
                <Icon aria-hidden className="size-4" /> {label}
              </button>
            ))}
          </div>
        </div>
        {view === "calendar" ? (
          <div className="overflow-hidden rounded-2xl border border-border bg-white/60">
            <div className="grid grid-cols-7 border-b border-border text-center text-xs font-semibold">
              {WEEKDAY_NAMES.map((name, index) => (
                <abbr
                  key={name}
                  title={WEEKDAY_NAMES_KO[index]}
                  className="border-r border-border py-3 no-underline last:border-r-0"
                >
                  {name === "THR" ? "THU" : name}
                </abbr>
              ))}
            </div>
            {weeks.map((week) => (
              <div
                key={dayKey(week[0])}
                className="grid min-h-[142px] grid-cols-7 border-b border-border last:border-b-0 lg:min-h-[150px]"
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
                        "flex min-w-0 flex-col border-r border-border px-1.5 py-2 last:border-r-0 lg:px-3",
                        !inMonth && "bg-[var(--calendar-wash)]/40",
                        isToday && "rounded-xl bg-[var(--calendar-blue)] text-primary-foreground",
                      )}
                    >
                      <time
                        dateTime={key}
                        aria-current={isToday ? "date" : undefined}
                        className={cn(
                          "px-1 pb-1 text-sm font-semibold",
                          !inMonth && !isToday && "text-muted-foreground",
                        )}
                      >
                        {date.getUTCDate()}
                      </time>
                      <ul className={cn("flex flex-col py-1", !inMonth && "opacity-50")}>
                        {visibleEvents.map((event) => {
                          return (
                            <li
                              key={`${event.type}-${event.posting.id}`}
                              className="relative flex h-7 items-center"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenPosting(event.posting.id)}
                                title={`${event.posting.companyName} · ${event.posting.title}`}
                                aria-label={`${event.type === "start" ? "접수 시작" : event.type === "end" ? "접수 마감" : "수시 채용"}: ${event.posting.companyName}, ${event.posting.title}`}
                                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md pr-6 text-left hover:bg-primary/15 focus-visible:outline-2 focus-visible:outline-current"
                              >
                                <CompanyLogo
                                  companyName={event.posting.companyName}
                                  logoUrl={event.posting.logoUrl}
                                  className="size-6 rounded-md border border-border bg-white p-0.5 text-[10px]"
                                />
                                <span className="truncate text-xs font-medium xl:text-[13px]">
                                  {event.posting.companyName}
                                </span>
                              </button>
                              <div className="absolute right-1">
                                <FavoriteButton
                                  postingId={event.posting.id}
                                  compact
                                  className={cn(
                                    "size-5 min-h-5 border-0 bg-transparent p-0 [&_svg]:size-3.5",
                                    isToday ? "text-white" : "text-muted-foreground",
                                  )}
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
                              className={cn(
                                "flex items-center rounded px-1 py-1 text-left text-xs font-semibold hover:underline",
                                !isToday && "text-[var(--calendar-blue)]",
                              )}
                            >
                              {`+${hiddenCount}개 더보기`}{" "}
                              <ChevronRight aria-hidden className="size-3 shrink-0" />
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
        ) : (
          <div className="overflow-hidden rounded-2xl border border-border bg-white/70">
            {monthEvents.length === 0 && (
              <p className="px-5 py-16 text-center text-sm text-muted-foreground">
                이 달에 표시할 일정이 없습니다.
              </p>
            )}
            <ul className="divide-y divide-border">
              {monthEvents.slice(0, listLimit).map(({ date, event }, index) => {
                const { posting, type } = event;
                const companyHeading =
                  view === "company" &&
                  monthEvents[index - 1]?.event.posting.companyName !== posting.companyName;
                return (
                  <li key={`${date}-${type}-${posting.id}`}>
                    {companyHeading && (
                      <p className="bg-[var(--calendar-wash)] px-4 py-2 text-sm font-semibold text-[var(--calendar-blue)]">
                        {posting.companyName}
                      </p>
                    )}
                    <div className="flex items-center gap-3 px-4">
                      <button
                        type="button"
                        onClick={() => onOpenPosting(posting.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3 text-left hover:bg-accent"
                      >
                        <time
                          dateTime={date}
                          className="shrink-0 text-xs text-muted-foreground tabular-nums"
                        >
                          {date.slice(5).replace("-", ".")}
                        </time>
                        <EventBadge type={type} />
                        <CompanyLogo
                          companyName={posting.companyName}
                          logoUrl={posting.logoUrl}
                          className="size-7 text-xs"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-xs text-muted-foreground">
                            {posting.companyName}
                          </span>
                          <span className="block truncate text-sm font-semibold">
                            {posting.title}
                          </span>
                        </span>
                      </button>
                      <FavoriteButton postingId={posting.id} compact />
                    </div>
                  </li>
                );
              })}
            </ul>
            {monthEvents.length > listLimit && (
              <button
                type="button"
                onClick={() => setListLimit((limit) => limit + 30)}
                className="w-full border-t border-border px-4 py-3 text-sm font-semibold text-[var(--calendar-blue)] hover:bg-accent"
              >
                일정 더보기
              </button>
            )}
          </div>
        )}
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
