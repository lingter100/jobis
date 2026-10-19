"use client";

import { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, PanelLeftClose, PanelLeftOpen, Star } from "lucide-react";

import { WEEKDAY_NAMES, dayKey, type CalendarEvent } from "@/features/recruit-calendar/calendar";
import { EventBadge } from "@/features/recruit-calendar/components/EventBadge";
import { cn } from "@/lib/utils";

type CalendarMonthViewProps = {
  monthLabel: string;
  month: number;
  weeks: Date[][];
  eventsByDate: Map<string, CalendarEvent[]>;
  todayKey: string;
  starred: Set<string>;
  panelOpen: boolean;
  onTogglePanel: () => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleStar: (postingId: string) => void;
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
  starred,
  panelOpen,
  onTogglePanel,
  onPrev,
  onNext,
  onToggleStar,
  onOpenPosting,
  onVisibleWeeksChange,
}: CalendarMonthViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);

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
    <div ref={scrollRef} className="min-w-0 flex-1 overflow-y-auto">
      <div className="sticky top-0 z-10 border-b border-[#ddd] bg-[#f7f7f5]">
        <div className="relative flex h-12 items-center justify-center gap-6">
          <button
            type="button"
            aria-label={panelOpen ? "미니 캘린더 닫기" : "미니 캘린더 열기"}
            onClick={onTogglePanel}
            className="absolute left-2 flex size-8 items-center justify-center text-[#999]"
          >
            {panelOpen ? (
              <PanelLeftClose aria-hidden className="size-5" />
            ) : (
              <PanelLeftOpen aria-hidden className="size-5" />
            )}
          </button>
          <button type="button" aria-label="이전 달" onClick={onPrev}>
            <ChevronLeft aria-hidden className="size-6 text-[#555]" />
          </button>
          <strong className="text-[28px] leading-none font-bold text-primary">{monthLabel}</strong>
          <button type="button" aria-label="다음 달" onClick={onNext}>
            <ChevronRight aria-hidden className="size-6 text-[#555]" />
          </button>
        </div>
        <div className="grid grid-cols-7 bg-white text-center text-[15px] text-[#555]">
          {WEEKDAY_NAMES.map((name) => (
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

              return (
                <div
                  key={key}
                  className="flex min-w-0 flex-col border-r border-[#f2f2f2] last:border-r-0"
                >
                  <time
                    dateTime={key}
                    className={cn(
                      "border-b border-[#f2f2f2] py-1 text-center text-[15px]",
                      inMonth ? "text-[#555]" : "text-[#bbb]",
                      isToday && "bg-primary font-bold text-white",
                    )}
                  >
                    {date.getUTCDate()}
                  </time>
                  <ul className={cn("flex flex-col py-1", !inMonth && "opacity-50")}>
                    {events.map((event) => {
                      const isStarred = starred.has(event.posting.id);
                      return (
                        <li
                          key={`${event.type}-${event.posting.id}`}
                          className="group relative flex h-[26px] items-center"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenPosting(event.posting.id)}
                            className="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-6 pl-1.5 text-left hover:bg-accent"
                          >
                            <EventBadge type={event.type} />
                            <span className="truncate text-[15px] text-[#333]">
                              {event.posting.companyName}
                            </span>
                          </button>
                          <button
                            type="button"
                            aria-label={isStarred ? "즐겨찾기 해제" : "즐겨찾기"}
                            aria-pressed={isStarred}
                            onClick={() => onToggleStar(event.posting.id)}
                            className="absolute right-1 flex size-5 items-center justify-center"
                          >
                            <Star
                              aria-hidden
                              className={cn(
                                "size-4",
                                isStarred
                                  ? "fill-[#f5c242] text-[#f5c242]"
                                  : "fill-[#ddd] text-[#ddd]",
                              )}
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
