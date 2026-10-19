import Link from "next/link";
import { ChevronLeft, ChevronRight, Info } from "lucide-react";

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

/** PC 왼쪽 패널: 미니 달력 → TIP → 광고 자리 */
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
    <div className="flex w-[250px] shrink-0 flex-col gap-5 overflow-y-auto border-r border-[#ddd] px-3 py-5">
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

      <div className="rounded-lg border border-mint bg-mint/15 px-4 py-3">
        <p className="flex items-center gap-1 text-sm text-[#333]">
          <Info aria-hidden className="size-4 text-mint" />
          TIP - 관심 기업
        </p>
        <p className="mt-1 text-[13px] leading-[18px] text-[#555]">
          관심 있는 기업의 공고를 놓치지 않게 알림을 설정하세요 💡
        </p>
        <Link
          href={ROUTES.comingSoon}
          className="mt-1 block text-right text-[13px] text-[#555] underline underline-offset-2"
        >
          바로가기
        </Link>
      </div>

      {/* 광고 자리 */}
      <div
        aria-hidden
        className="flex h-[320px] items-center justify-center rounded-lg border border-[#eee] bg-white text-sm text-[#bbb]"
      >
        광고
      </div>
    </div>
  );
}
