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
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#5c5e68]">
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
      <label className="flex h-7 cursor-pointer items-center gap-1.5 whitespace-nowrap">
        <input
          type="checkbox"
          checked={filters.excludeClosed}
          onChange={(event) => onChange({ excludeClosed: event.target.checked })}
          className="size-3.5 accent-[#1c1d22]"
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
          className="inline-flex h-7 items-center gap-1 rounded-[5px] px-1.5 text-[13px] text-[#8a8c95] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
        >
          <RotateCcw aria-hidden className="size-3" />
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
    <label className="relative flex h-7 cursor-pointer items-center gap-1 rounded-[5px] pl-1.5 text-[13px] text-[#5c5e68] focus-within:outline-2 hover:bg-[#f4f4f2]">
      <span className="shrink-0">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as Value)}
        className={
          value
            ? "h-7 max-w-36 cursor-pointer appearance-none truncate bg-transparent pr-5 font-semibold text-[#1c1d22] outline-none"
            : "h-7 max-w-36 cursor-pointer appearance-none truncate bg-transparent pr-5 outline-none"
        }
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
      <ChevronDown aria-hidden className="pointer-events-none absolute right-1 size-3.5" />
    </label>
  );
}
