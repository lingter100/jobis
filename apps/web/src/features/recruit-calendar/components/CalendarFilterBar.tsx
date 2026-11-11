import { ChevronDown, RotateCcw } from "lucide-react";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  INITIAL_CALENDAR_FILTERS,
  type CalendarEventType,
  type CalendarFilters,
} from "@/features/recruit-calendar/calendar";

export type ScheduleFilter = CalendarEventType | "";

type CalendarFilterBarProps = {
  filters: CalendarFilters;
  schedule: ScheduleFilter;
  onScheduleChange: (schedule: ScheduleFilter) => void;
  onChange: (patch: Partial<CalendarFilters>) => void;
};

export function CalendarFilterBar({
  filters,
  schedule,
  onScheduleChange,
  onChange,
}: CalendarFilterBarProps) {
  const active = Object.values(filters).some(Boolean) || Boolean(schedule);
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-3xl border border-white bg-white/70 px-4 py-3 lg:gap-3 lg:px-5">
      <FilterSelect
        label="채용형태"
        value={filters.employmentType}
        options={EMPLOYMENT_TYPES}
        onChange={(employmentType) => onChange({ employmentType })}
      />
      <FilterSelect
        label="기업분류"
        value={filters.companyType}
        options={COMPANY_TYPES}
        onChange={(companyType) => onChange({ companyType })}
      />
      <FilterSelect
        label="직무"
        value={filters.category}
        options={JOB_CATEGORIES}
        onChange={(category) => onChange({ category })}
      />
      <FilterSelect
        label="채용일정"
        value={schedule}
        options={
          [
            ["start", "접수 시작"],
            ["end", "접수 마감"],
            ["rolling", "수시"],
          ] as const
        }
        onChange={onScheduleChange}
      />
      <label className="flex min-h-10 cursor-pointer items-center gap-2 pl-1 text-sm whitespace-nowrap text-[var(--calendar-blue)]">
        <input
          type="checkbox"
          checked={filters.excludeClosed}
          onChange={(event) => onChange({ excludeClosed: event.target.checked })}
          className="size-4 accent-[var(--calendar-blue)]"
        />
        마감 공고 제외
      </label>
      {active && (
        <button
          type="button"
          onClick={() => {
            onChange(INITIAL_CALENDAR_FILTERS);
            onScheduleChange("");
          }}
          className="inline-flex min-h-10 items-center gap-1 rounded-full px-2 text-xs text-[var(--calendar-blue)] hover:bg-[var(--calendar-wash)]"
        >
          <RotateCcw aria-hidden className="size-3.5" />
          초기화
        </button>
      )}
    </div>
  );
}

function FilterSelect<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: readonly (Value | readonly [Value, string])[];
  onChange: (value: Value) => void;
}) {
  return (
    <label className="relative flex min-w-32 flex-1 items-center gap-2 rounded-full border border-input bg-white/65 pl-3 text-sm text-foreground focus-within:ring-2 focus-within:ring-[var(--calendar-brand)] lg:pl-4">
      <span className="shrink-0 font-medium">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as Value)}
        className="h-9 min-w-0 flex-1 cursor-pointer appearance-none truncate rounded-r-full bg-transparent pr-7 outline-none"
      >
        <option value="">전체</option>
        {options.map((option) => {
          const [key, name] = typeof option === "string" ? [option, option] : option;
          return (
            <option key={key} value={key}>
              {name}
            </option>
          );
        })}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 size-4" />
    </label>
  );
}
