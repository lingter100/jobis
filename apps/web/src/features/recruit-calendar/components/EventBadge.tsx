import { EVENT_LABEL, type CalendarEventType } from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";

const BADGE_STYLE: Record<CalendarEventType, string> = {
  start: "bg-[#e6f1f5] text-[#0e7596]",
  end: "bg-[#fbeeea] text-[#b0452f]",
  rolling: "bg-[#e4f3ee] text-[#1c7a6a]",
};

const DOT_STYLE: Record<CalendarEventType, string> = {
  start: "bg-[#0e7596]",
  end: "bg-[#b0452f]",
  rolling: "bg-[#2c9d82]",
};

const LABEL_NAME: Record<CalendarEventType, string> = {
  start: "시작",
  end: "마감",
  rolling: "수시",
};

/** 일정 종류 표시: 시(시작) · 끝(마감) · 수(수시) */
export function EventBadge({ type, className }: { type: CalendarEventType; className?: string }) {
  return (
    <span
      aria-label={LABEL_NAME[type]}
      className={cn(
        "flex size-[18px] shrink-0 items-center justify-center rounded-[4px] text-[11px] leading-none font-semibold",
        BADGE_STYLE[type],
        className,
      )}
    >
      {EVENT_LABEL[type]}
    </span>
  );
}

/** 모바일 달력 칸의 일정 점 */
export function EventDot({ type }: { type: CalendarEventType }) {
  return (
    <span
      aria-label={LABEL_NAME[type]}
      className={cn("mr-[2px] size-1 shrink-0 rounded-full", DOT_STYLE[type])}
    />
  );
}
