"use client";

import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ROUTES } from "@/constants/routes";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  WEEKDAY_NAMES_KO,
  dayKey,
  formatRemaining,
  type CalendarEvent,
  type CalendarFilters,
} from "@/features/recruit-calendar/calendar";
import { EventBadge, EventDot } from "@/features/recruit-calendar/components/EventBadge";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 칸 하나에 보여주는 공고 수. 넘치면 +N으로 표시한다. */
const MAX_VISIBLE_EVENTS = 4;

type MobileRecruitCalendarProps = {
  monthLabel: string;
  month: number;
  weeks: Date[][];
  eventsByDate: Map<string, CalendarEvent[]>;
  prevCount: number;
  nextCount: number;
  today: Date;
  /** 선택한 날짜가 없으면 오늘 칸에 테두리를 표시한다 */
  todayKey: string;
  filters: CalendarFilters;
  selectedKey: string | null;
  onChangeFilters: (patch: Partial<CalendarFilters>) => void;
  onPrev: () => void;
  onNext: () => void;
  onSelectDay: (key: string | null) => void;
};

/** 모바일 채용달력: 필터 칩 → 월 이동(이전·다음 달 건수) → 화면을 채우는 월 달력 → 날짜별 목록 시트 */
export function MobileRecruitCalendar({
  monthLabel,
  month,
  weeks,
  eventsByDate,
  prevCount,
  nextCount,
  today,
  todayKey,
  filters,
  selectedKey,
  onChangeFilters,
  onPrev,
  onNext,
  onSelectDay,
}: MobileRecruitCalendarProps) {
  const selectedEvents = selectedKey ? (eventsByDate.get(selectedKey) ?? []) : [];

  return (
    <div className="flex h-[calc(100dvh-52px)] flex-col overflow-hidden bg-white text-[#1c1d22]">
      <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-[#ececea] px-3 py-2">
        <FilterChip
          label="직무"
          value={filters.category}
          options={JOB_CATEGORIES}
          onChange={(category) => onChangeFilters({ category })}
        />
        <FilterChip
          label="기업분류"
          value={filters.companyType}
          options={COMPANY_TYPES}
          onChange={(companyType) => onChangeFilters({ companyType })}
        />
        <FilterChip
          label="채용형태"
          value={filters.employmentType}
          options={EMPLOYMENT_TYPES}
          onChange={(employmentType) => onChangeFilters({ employmentType })}
        />
      </div>

      <div className="flex h-11 shrink-0 items-center px-3">
        <button
          type="button"
          aria-label="이전 달"
          onClick={onPrev}
          className="flex h-9 flex-1 items-center gap-0.5"
        >
          <ChevronLeft aria-hidden className="size-4 text-[#5c5e68]" />
          <span className="text-[12px] text-[#8a8c95] tabular-nums">
            <strong className="font-semibold text-[#5c5e68]">{prevCount}</strong>건
          </span>
        </button>
        <p className="text-[16px] font-[650] text-[#1c1d22] tabular-nums">
          {monthLabel.replace(/^(\d+)\.0?(\d+)$/, "$1년 $2월")}
        </p>
        <button
          type="button"
          aria-label="다음 달"
          onClick={onNext}
          className="flex h-9 flex-1 items-center justify-end gap-0.5"
        >
          <span className="text-[12px] text-[#8a8c95] tabular-nums">
            <strong className="font-semibold text-[#5c5e68]">{nextCount}</strong>건
          </span>
          <ChevronRight aria-hidden className="size-4 text-[#5c5e68]" />
        </button>
      </div>

      <div className="grid shrink-0 grid-cols-7 border-y border-[#ececea]">
        {WEEKDAY_NAMES_KO.map((name) => (
          <span key={name} className="py-1.5 text-center text-[12px] text-[#8a8c95]">
            {name}
          </span>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {weeks.map((week) => (
          <div
            key={dayKey(week[0])}
            className="grid min-h-0 flex-1 grid-cols-7 border-b border-[#f0f0ee]"
          >
            {week.map((date) => {
              const key = dayKey(date);
              const events = eventsByDate.get(key) ?? [];
              const inMonth = date.getUTCMonth() === month;
              const hidden = events.length - MAX_VISIBLE_EVENTS;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => onSelectDay(key)}
                  aria-label={`${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일 공고 ${events.length}건`}
                  className={cn(
                    "flex min-w-0 flex-col overflow-hidden border border-transparent px-1 pt-1 text-left",
                    key === (selectedKey ?? todayKey) && "rounded-[5px] border-[#1c1d22]",
                  )}
                >
                  <span className="flex items-start justify-between px-0.5">
                    <span
                      className={cn(
                        "text-[12px] tabular-nums",
                        inMonth ? "text-[#8a8c95]" : "text-[#c4c5ca]",
                        key === todayKey && "font-bold text-[#1c1d22]",
                      )}
                    >
                      {date.getUTCDate()}
                    </span>
                    {hidden > 0 && (
                      <span className="text-[10px] text-[#8a8c95] tabular-nums">+{hidden}</span>
                    )}
                  </span>
                  <span className={cn("mt-0.5 flex flex-col gap-px", !inMonth && "opacity-50")}>
                    {events.slice(0, MAX_VISIBLE_EVENTS).map((event) => (
                      <span
                        key={`${event.type}-${event.posting.id}`}
                        className="flex h-3 items-center"
                      >
                        <EventDot type={event.type} />
                        <span className="truncate text-[10px] leading-3 text-[#1c1d22]">
                          {event.posting.companyName}
                        </span>
                      </span>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <Sheet open={selectedKey !== null} onOpenChange={(open) => !open && onSelectDay(null)}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          aria-describedby={undefined}
          className="max-h-[80dvh] gap-0 rounded-t-md border-[#ececea] bg-white text-[#1c1d22] shadow-none"
        >
          <span aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-[#e2e2de]" />
          <SheetTitle className="px-4 pt-3 text-[15px] font-[650] text-[#1c1d22]">
            {selectedKey && formatDayTitle(selectedKey)}
          </SheetTitle>
          <p className="border-b border-[#ececea] px-4 pt-0.5 pb-3 text-[13px] text-[#8a8c95]">
            {selectedEvents.length
              ? `채용 일정 ${selectedEvents.length}건`
              : "이 날짜에 표시할 채용 일정이 없어요."}
          </p>
          <ul className="overflow-y-auto">
            {selectedEvents.map((event) => (
              <li key={`${event.type}-${event.posting.id}`} className="border-b border-[#f3f3f1]">
                <Link
                  href={ROUTES.jobView(event.posting.id)}
                  className="block px-4 py-3 active:bg-[#f8f8f6]"
                >
                  <span className="flex items-center gap-1.5">
                    <EventBadge type={event.type} />
                    <span className="text-[14px] font-semibold text-[#1c1d22]">
                      {event.posting.companyName}
                    </span>
                  </span>
                  <span className="mt-1 block text-[13px] leading-5 text-[#5c5e68]">
                    {event.posting.title}
                  </span>
                  <span className="block text-[13px] leading-5 text-[#8a8c95]">
                    {event.posting.isRolling ? (
                      "수시채용"
                    ) : (
                      <>
                        ~ {formatDateTime(event.posting.endAt)}{" "}
                        <span className="text-[#b0452f]">
                          ({formatRemaining(event.posting.endAt, today)})
                        </span>
                      </>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function formatDayTitle(key: string) {
  const date = new Date(`${key}T00:00:00Z`);
  return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일(${WEEKDAY_NAMES_KO[date.getUTCDay()]})`;
}

type FilterChipProps = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
};

function FilterChip({ label, value, options, onChange }: FilterChipProps) {
  return (
    <label className="relative flex h-8 shrink-0 items-center rounded-[5px] pr-6 pl-2 active:bg-[#f4f4f2]">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-8 appearance-none bg-transparent text-[13px] text-[#5c5e68] outline-none",
          value && "font-semibold text-[#1c1d22]",
        )}
      >
        <option value="">{label} 전체</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-1.5 size-3.5 text-[#8a8c95]"
      />
    </label>
  );
}
