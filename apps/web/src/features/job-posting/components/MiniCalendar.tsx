import { toDateKey } from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

type MiniCalendarProps = {
  /** 표시할 달의 아무 날짜 (ISO 8601) */
  date: string;
  /** 강조할 날짜 (ISO 8601) */
  highlight?: string[];
};

/** 공고 상세 왼쪽의 작은 달력. 채용달력 화면이 생기기 전까지 표시만 한다. */
export function MiniCalendar({ date, highlight = [] }: MiniCalendarProps) {
  // 날짜는 한국 시간 기준으로 본다 (한국 자정 00:00+09:00은 UTC로 전날이다)
  const [year, monthNumber] = toDateKey(date).split("-").map(Number);
  const month = monthNumber - 1;
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const lastDate = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const highlighted = new Set(
    highlight
      .map((iso) => toDateKey(iso).split("-").map(Number))
      .filter(([y, m]) => y === year && m === month + 1)
      .map(([, , d]) => d),
  );

  const cells: (number | null)[] = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: lastDate }, (_, i) => i + 1),
  ];

  return (
    <div className="rounded-md border border-[#ececea] bg-white p-2 text-center">
      <p className="text-xs font-semibold text-[#1c1d22]">
        {year}.{String(month + 1).padStart(2, "0")}
      </p>
      <div className="mt-2 grid grid-cols-7 gap-y-1 text-[9px] text-[#8a8c95]">
        {WEEKDAYS.map((day) => (
          <span key={day}>{day}</span>
        ))}
        {cells.map((day, index) => (
          <span
            key={index}
            className={cn(
              "text-[#5c5e68]",
              day !== null &&
                highlighted.has(day) &&
                "rounded-sm bg-primary font-semibold text-white",
            )}
          >
            {day ?? ""}
          </span>
        ))}
      </div>
    </div>
  );
}
