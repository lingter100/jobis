import { EVENT_LABEL, type CalendarEventType } from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";

const BADGE_STYLE: Record<CalendarEventType, string> = {
  start: "bg-primary text-white",
  end: "bg-navy text-white",
  rolling: "bg-mint text-navy",
};

const DOT_STYLE: Record<CalendarEventType, string> = {
  start: "bg-primary",
  end: "bg-navy",
  rolling: "bg-mint",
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
        "flex size-[18px] shrink-0 items-center justify-center rounded-[4px] text-[11px] leading-none font-bold",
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
