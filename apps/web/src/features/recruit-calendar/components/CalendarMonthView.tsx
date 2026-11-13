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

/** 즐겨찾기한 별은 민트색으로 채운다 (단추 기본 노란색을 이 화면에서만 바꾼다) */
const STAR_ON =
  "[&[aria-pressed=true]_svg]:fill-[#2c9d82] [&[aria-pressed=true]_svg]:text-[#2c9d82]";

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
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-[#ececea] px-5 py-1.5">
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="이전 달"
              onClick={() => {
                setListLimit(30);
                onPrev();
              }}
              className="grid size-7 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
            >
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            <strong className="min-w-[4.5rem] text-center text-[16px] leading-none font-[650] text-[#1c1d22] tabular-nums">
              {monthLabel}
            </strong>
            <button
              type="button"
              aria-label="다음 달"
              onClick={() => {
                setListLimit(30);
                onNext();
              }}
              className="grid size-7 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
            >
              <ChevronRight aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setListLimit(30);
                onToday();
              }}
              className="ml-2 inline-flex h-7 items-center gap-1.5 rounded-md border border-[#d8d8d4] px-2.5 text-[13px] font-semibold hover:bg-[#f6f6f4]"
            >
              <CalendarDays aria-hidden className="size-3.5 text-[#5c5e68]" /> 오늘
            </button>
          </div>
          <div role="group" aria-label="일정 보기 방식" className="inline-flex gap-0.5">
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
                className="inline-flex h-7 items-center gap-1.5 rounded-[5px] px-2.5 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2] aria-pressed:bg-[#f1f1ee] aria-pressed:font-semibold aria-pressed:text-[#1c1d22]"
              >
                <Icon aria-hidden className="size-3.5" /> {label}
              </button>
            ))}
          </div>
        </div>
        {view === "calendar" ? (
          <div>
            <div className="grid grid-cols-7 border-b border-[#ececea] text-[12px] text-[#8a8c95]">
              {WEEKDAY_NAMES.map((name, index) => (
                <abbr
                  key={name}
                  title={WEEKDAY_NAMES_KO[index]}
                  className="px-2.5 py-[7px] no-underline"
                >
                  {name === "THR" ? "THU" : name}
                </abbr>
              ))}
            </div>
            {weeks.map((week) => (
              <div
                key={dayKey(week[0])}
                className="grid min-h-[124px] grid-cols-7 border-b border-[#f0f0ee]"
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
                        "flex min-w-0 flex-col border-r border-[#f0f0ee] px-1.5 py-1.5 last:border-r-0",
                        !inMonth && "bg-[#fafaf9]",
                      )}
                    >
                      <time
                        dateTime={key}
                        aria-current={isToday ? "date" : undefined}
                        className={cn(
                          "self-start px-1 text-[12px] leading-5 text-[#8a8c95] tabular-nums",
                          !inMonth && !isToday && "text-[#c4c5ca]",
                          isToday &&
                            "font-bold text-[#1c1d22] underline decoration-2 underline-offset-[3px]",
                        )}
                      >
                        {date.getUTCDate()}
                      </time>
                      <ul className={cn("flex flex-col pt-0.5", !inMonth && "opacity-50")}>
                        {visibleEvents.map((event) => {
                          return (
                            <li
                              key={`${event.type}-${event.posting.id}`}
                              className="relative flex h-6 items-center"
                            >
                              <button
                                type="button"
                                onClick={() => onOpenPosting(event.posting.id)}
                                title={`${event.posting.companyName} · ${event.posting.title}`}
                                aria-label={`${event.type === "start" ? "접수 시작" : event.type === "end" ? "접수 마감" : "수시 채용"}: ${event.posting.companyName}, ${event.posting.title}`}
                                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-[5px] pr-6 pl-1 text-left hover:bg-[#f6f6f4] focus-visible:outline-2 focus-visible:outline-[#1c1d22]"
                              >
                                <CompanyLogo
                                  companyName={event.posting.companyName}
                                  logoUrl={event.posting.logoUrl}
                                  className="size-4 rounded-[3px] border border-[#ececea] bg-white text-[9px]"
                                />
                                <span className="truncate text-[13px] text-[#1c1d22]">
                                  {event.posting.companyName}
                                </span>
                              </button>
                              <div className="absolute right-1">
                                <FavoriteButton
                                  postingId={event.posting.id}
                                  compact
                                  className={cn(
                                    "size-5 min-h-5 border-0 bg-transparent p-0 text-[#b5b6bb] hover:bg-transparent hover:text-[#1c1d22] [&_svg]:size-3.5",
                                    STAR_ON,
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
                              className="flex h-5 items-center rounded px-1 text-left text-[12px] text-[#8a8c95] hover:text-[#1c1d22] hover:underline"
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
          <div>
            {monthEvents.length === 0 && (
              <p className="px-5 py-10 text-center text-[13px] text-[#8a8c95]">
                이 달에 표시할 일정이 없습니다.
              </p>
            )}
            <ul>
              {monthEvents.slice(0, listLimit).map(({ date, event }, index) => {
                const { posting, type } = event;
                const companyHeading =
                  view === "company" &&
                  monthEvents[index - 1]?.event.posting.companyName !== posting.companyName;
                return (
                  <li key={`${date}-${type}-${posting.id}`}>
                    {companyHeading && (
                      <p className="border-b border-[#ececea] bg-[#f6f6f4] px-5 py-1.5 text-[12.5px] font-semibold text-[#5c5e68]">
                        {posting.companyName}
                      </p>
                    )}
                    <div className="flex min-h-[42px] items-center gap-2 border-b border-[#f3f3f1] px-5 hover:bg-[#f8f8f6]">
                      <button
                        type="button"
                        onClick={() => onOpenPosting(posting.id)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-left focus-visible:outline-2 focus-visible:outline-[#1c1d22]"
                      >
                        <time
                          dateTime={date}
                          className="w-10 shrink-0 text-[12.5px] text-[#8a8c95] tabular-nums"
                        >
                          {date.slice(5).replace("-", ".")}
                        </time>
                        <EventBadge type={type} />
                        <CompanyLogo
                          companyName={posting.companyName}
                          logoUrl={posting.logoUrl}
                          className="size-5 rounded-[4px] border border-[#ececea] bg-white text-[10px]"
                        />
                        <span className="flex min-w-0 items-baseline gap-2.5">
                          <span className="block max-w-[40%] shrink-0 truncate text-[13px] text-[#5c5e68]">
                            {posting.companyName}
                          </span>
                          <span className="block truncate text-[14px] font-semibold text-[#1c1d22]">
                            {posting.title}
                          </span>
                        </span>
                      </button>
                      <FavoriteButton
                        postingId={posting.id}
                        compact
                        className={cn(
                          "size-7 min-h-7 border-0 bg-transparent p-0 text-[#b5b6bb] hover:bg-transparent hover:text-[#1c1d22]",
                          STAR_ON,
                        )}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
            {monthEvents.length > listLimit && (
              <button
                type="button"
                onClick={() => setListLimit((limit) => limit + 30)}
                className="h-10 w-full border-b border-[#f0f0ee] px-5 text-[13px] font-semibold text-[#5c5e68] hover:bg-[#f8f8f6] hover:text-[#1c1d22]"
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
          className="w-full gap-0 border-[#ececea] bg-white text-[#1c1d22] shadow-none sm:max-w-md"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (!openingPosting.current) returnFocus.current?.focus();
            openingPosting.current = false;
          }}
        >
          <div className="border-b border-[#ececea] px-5 py-3.5 pr-12">
            <SheetTitle className="text-[15px] font-[650] text-[#1c1d22]">
              {selectedDate?.replaceAll("-", ".")} 채용 일정
            </SheetTitle>
            <SheetDescription className="mt-0.5 text-[13px] text-[#8a8c95]">
              총 {selectedEvents.length}개 일정 · 공고를 선택하면 상세 내용을 볼 수 있어요.
            </SheetDescription>
          </div>
          <div className="space-y-2.5 border-b border-[#ececea] px-5 py-3">
            <label className="flex h-9 items-center gap-2 rounded-md border border-[#e2e2de] px-3 focus-within:border-[#1c1d22] hover:border-[#c9c9c4] focus-within:hover:border-[#1c1d22]">
              <Search aria-hidden className="size-4 text-[#8a8c95]" />
              <input
                type="search"
                aria-label="선택한 날짜의 공고 검색"
                placeholder="기업명이나 공고 제목 검색"
                value={dayQuery}
                onChange={(event) => setDayQuery(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[#8a8c95]"
              />
            </label>
            <div role="group" aria-label="날짜별 일정 종류" className="flex flex-wrap gap-0.5">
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
                    "h-7 rounded-[5px] px-2.5 text-[13px] tabular-nums focus-visible:outline-2 focus-visible:outline-[#1c1d22]",
                    dayType === value
                      ? "bg-[#f1f1ee] font-semibold text-[#1c1d22]"
                      : "font-medium text-[#5c5e68] hover:bg-[#f4f4f2]",
                  )}
                >
                  {label}{" "}
                  {value === "all"
                    ? selectedEvents.length
                    : selectedEvents.filter((event) => event.type === value).length}
                </button>
              ))}
            </div>
            <p role="status" className="text-[12px] text-[#8a8c95] tabular-nums">
              {visibleDayEvents.length}개 일정 표시
            </p>
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {visibleDayEvents.length === 0 && (
              <li className="px-5 py-10 text-center text-[13px] leading-6 text-[#8a8c95]">
                조건에 맞는 일정이 없습니다.
                <br />
                검색어나 일정 종류를 바꿔 주세요.
              </li>
            )}
            {visibleDayEvents.map((event) => (
              <li
                key={`${event.type}-${event.posting.id}`}
                className="flex items-center gap-2 border-b border-[#f3f3f1] px-5 hover:bg-[#f8f8f6]"
              >
                <button
                  type="button"
                  onClick={() => {
                    openingPosting.current = true;
                    setSelectedDate(null);
                    onOpenPosting(event.posting.id);
                  }}
                  className="flex min-w-0 flex-1 items-start gap-2.5 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-[#1c1d22]"
                >
                  <EventBadge type={event.type} className="mt-px" />
                  <span className="min-w-0">
                    <span className="block text-[14px] leading-5 font-semibold text-[#1c1d22]">
                      {event.posting.companyName}
                    </span>
                    <span className="block text-[13px] leading-5 text-[#5c5e68]">
                      {event.posting.title}
                    </span>
                  </span>
                </button>
                <FavoriteButton
                  postingId={event.posting.id}
                  compact
                  className={cn(
                    "size-7 min-h-7 border-0 bg-transparent p-0 text-[#b5b6bb] hover:bg-transparent hover:text-[#1c1d22]",
                    STAR_ON,
                  )}
                />
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </>
  );
}
