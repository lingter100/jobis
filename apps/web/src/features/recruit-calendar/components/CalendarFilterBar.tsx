import { ChevronDown, Search, Sparkles, Star } from "lucide-react";

import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import type { CalendarFilters } from "@/features/recruit-calendar/calendar";
import { AddScheduleDialog } from "@/features/recruit-calendar/components/AddScheduleDialog";
import { cn } from "@/lib/utils";

type CalendarFilterBarProps = {
  filters: CalendarFilters;
  onChange: (patch: Partial<CalendarFilters>) => void;
  /** 일정 추가 창의 기본 날짜 (YYYY-MM-DD) */
  todayKey: string;
};

/** PC 채용달력 위쪽 필터: 검색 | 채용형태 · 기업분류 · 직무 · 채용일정 | 일정 추가 · Pick · 즐겨찾기 */
export function CalendarFilterBar({ filters, onChange, todayKey }: CalendarFilterBarProps) {
  return (
    <div className="flex shrink-0 items-center gap-4 border-b border-[#ddd] px-4 py-2.5 lg:px-8">
      <label className="flex h-[60px] min-w-0 flex-1 items-center gap-3 rounded-lg border border-[#ddd] bg-white px-4 shadow-sm">
        <Search aria-hidden className="size-5 shrink-0 text-[#777]" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs text-[#555]">기업명</span>
          <input
            type="search"
            value={filters.keyword}
            onChange={(event) => onChange({ keyword: event.target.value })}
            placeholder="기업명, 직무명, 공고명을 검색하세요."
            className="min-w-0 bg-transparent text-sm outline-none placeholder:text-[#999]"
          />
        </span>
      </label>

      <div className="flex h-[60px] shrink-0 items-center rounded-lg border border-[#ddd] bg-white px-4 shadow-sm">
        <FilterSelect
          label="채용형태"
          value={filters.employmentType}
          options={EMPLOYMENT_TYPES}
          onChange={(employmentType) => onChange({ employmentType })}
          className="w-[110px]"
        />
        <Divider />
        <FilterSelect
          label="기업분류"
          value={filters.companyType}
          options={COMPANY_TYPES}
          onChange={(companyType) => onChange({ companyType })}
          className="w-[110px] xl:w-[180px]"
        />
        <Divider />
        <FilterSelect
          label="직무"
          value={filters.category}
          options={JOB_CATEGORIES}
          onChange={(category) => onChange({ category })}
          className="w-[110px]"
        />
        <Divider />
        <div className="hidden w-[190px] flex-col xl:flex">
          <span className="text-xs text-[#555]">채용일정</span>
          <span className="flex items-center gap-2 text-sm">
            <span className="text-[#999]">채용일정 선택</span>
            <span aria-hidden className="h-3 w-px bg-[#ccc]" />
            <label className="flex cursor-pointer items-center gap-1 text-navy">
              <input
                type="checkbox"
                checked={filters.excludeClosed}
                onChange={(event) => onChange({ excludeClosed: event.target.checked })}
                className="accent-primary"
              />
              마감 공고 제외
            </label>
          </span>
        </div>
      </div>

      <AddScheduleDialog todayKey={todayKey} />
      <button
        type="button"
        className="hidden h-10 shrink-0 items-center gap-1 rounded-full border border-primary/40 px-4 text-sm text-primary lg:flex"
      >
        <Sparkles aria-hidden className="size-4" />
        Jobis Pick
      </button>
      <button
        type="button"
        aria-pressed={filters.starredOnly}
        onClick={() => onChange({ starredOnly: !filters.starredOnly })}
        className={cn(
          "hidden h-10 shrink-0 items-center gap-1 rounded-full border px-4 text-sm lg:flex",
          filters.starredOnly
            ? "border-[#f5c242] bg-[#fff8e1] font-semibold text-[#333]"
            : "border-[#eee] text-[#555]",
        )}
      >
        <Star aria-hidden className="size-4 fill-[#f5c242] text-[#f5c242]" />
        즐겨찾기
      </button>
    </div>
  );
}

function Divider() {
  return <span aria-hidden className="mx-4 h-8 w-px bg-[#ddd]" />;
}

type FilterSelectProps = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  className?: string;
};

function FilterSelect({ label, value, options, onChange, className }: FilterSelectProps) {
  return (
    <label className={`relative flex flex-col ${className ?? ""}`}>
      <span className="text-xs text-[#555]">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="appearance-none bg-transparent pr-6 text-sm text-navy outline-none"
      >
        <option value="">전체</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute right-0 bottom-0.5 size-4 text-[#777]"
      />
    </label>
  );
}
