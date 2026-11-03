import Link from "next/link";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";

import { EventBadge } from "@/features/recruit-calendar/components/EventBadge";
import { ROUTES } from "@/constants/routes";
import { WEEKDAY_NAMES_KO, dayKey } from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";

type CalendarSidePanelProps = {
  monthLabel: string;
  month: number;
  weeks: Date[][];
  /** 본문에 보이는 주 (미니 달력에 테두리로 표시) */
  visibleWeeks: Set<number>;
  todayKey: string;
  onPrev: () => void;
  onNext: () => void;
};

/** PC 왼쪽 패널: 미니 달력과 관심 공고 바로가기 */
export function CalendarSidePanel({
  monthLabel,
  month,
  weeks,
  visibleWeeks,
  todayKey,
  onPrev,
  onNext,
}: CalendarSidePanelProps) {
  return (
    <div className="hidden w-[250px] shrink-0 flex-col gap-5 overflow-y-auto border-r border-[#ddd] px-3 py-5 xl:flex">
      <div>
        <div className="flex items-center justify-between px-3">
          <button type="button" aria-label="이전 달" onClick={onPrev}>
            <ChevronLeft aria-hidden className="size-5 text-[#555]" />
          </button>
          <span className="text-lg text-[#333]">{monthLabel}</span>
          <button type="button" aria-label="다음 달" onClick={onNext}>
            <ChevronRight aria-hidden className="size-5 text-[#555]" />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-7 bg-ivory py-1 text-center text-sm text-[#555]">
          {WEEKDAY_NAMES_KO.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
        <div className="mt-1 flex flex-col">
          {weeks.map((week, index) => (
            <div
              key={dayKey(week[0])}
              className={cn(
                "grid grid-cols-7 rounded-full border border-transparent py-0.5 text-center text-sm",
                visibleWeeks.has(index) && "border-primary",
              )}
            >
              {week.map((date) => (
                <span
                  key={dayKey(date)}
                  className={cn(
                    "mx-auto flex size-7 items-center justify-center rounded-full",
                    date.getUTCMonth() === month ? "text-[#555]" : "text-[#bbb]",
                    dayKey(date) === todayKey && "border border-primary text-primary",
                  )}
                >
                  {date.getUTCDate()}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap gap-3 px-2 text-xs text-[#526273]" aria-label="일정 종류 안내">
        <span className="flex items-center gap-1">
          <EventBadge type="start" />
          접수 시작
        </span>
        <span className="flex items-center gap-1">
          <EventBadge type="end" />
          접수 마감
        </span>
        <span className="flex items-center gap-1">
          <EventBadge type="rolling" />
          수시 채용
        </span>
      </div>

      <div className="rounded-lg border border-mint bg-mint/15 px-4 py-3">
        <p className="flex items-center gap-1 text-sm text-[#333]">
          <Info aria-hidden className="size-4 text-mint" />
          관심 공고 모아보기
        </p>
        <p className="mt-1 text-[13px] leading-[18px] text-[#555]">
          별표로 저장한 공고의 접수 일정과 지원 정보를 한곳에서 확인하세요.
        </p>
        <Link
          href={ROUTES.favorites}
          className="mt-1 block text-right text-[13px] text-[#555] underline underline-offset-2"
        >
          관심 공고 보기
        </Link>
      </div>
    </div>
  );
}
