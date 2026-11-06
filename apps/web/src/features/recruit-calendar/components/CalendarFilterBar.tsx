import { ChevronDown, RotateCcw, Search, Star } from "lucide-react";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  INITIAL_CALENDAR_FILTERS,
  type CalendarFilters,
} from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";

type CalendarFilterBarProps = {
  filters: CalendarFilters;
  resultCount?: number;
  onChange: (patch: Partial<CalendarFilters>) => void;
};

/** 검색과 실제 동작하는 조건만 제공한다. 좁은 PC 화면에서는 두 줄로 배치한다. */
export function CalendarFilterBar({ filters, onChange, resultCount }: CalendarFilterBarProps) {
  const active =
    filters.keyword ||
    filters.employmentType ||
    filters.companyType ||
    filters.category ||
    filters.excludeClosed ||
    filters.starredOnly;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-[#e1e7ed] bg-[#f8fafc] px-4 py-3 lg:px-6">
      <label className="flex h-12 min-w-52 flex-1 items-center gap-2 rounded-xl border border-[#d8e2eb] bg-white px-3 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
        <Search aria-hidden className="size-4 shrink-0 text-[#82909f]" />
        <input
          aria-label="기업명·직무·공고 검색"
          type="search"
          value={filters.keyword}
          onChange={(event) => onChange({ keyword: event.target.value })}
          placeholder="기업명, 직무, 공고 검색"
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[#82909f]"
        />
      </label>
      <div className="flex min-h-12 flex-wrap items-center gap-3 rounded-xl border border-[#d8e2eb] bg-white px-3 py-1.5">
        <FilterSelect
          label="채용형태"
          value={filters.employmentType}
          options={EMPLOYMENT_TYPES}
          onChange={(employmentType) => onChange({ employmentType })}
          className="w-24"
        />
        <FilterSelect
          label="기업분류"
          value={filters.companyType}
          options={COMPANY_TYPES}
          onChange={(companyType) => onChange({ companyType })}
          className="w-24"
        />
        <FilterSelect
          label="직무"
          value={filters.category}
          options={JOB_CATEGORIES}
          onChange={(category) => onChange({ category })}
          className="w-28"
        />
      </div>
      <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-[#475467]">
        <input
          type="checkbox"
          checked={filters.excludeClosed}
          onChange={(event) => onChange({ excludeClosed: event.target.checked })}
          className="size-4 accent-primary"
        />
        마감 공고 제외
      </label>
      <button
        type="button"
        aria-pressed={filters.starredOnly}
        onClick={() => onChange({ starredOnly: !filters.starredOnly })}
        className={cn(
          "flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary",
          filters.starredOnly
            ? "border-[#e8ce76] bg-[#fff8e1] font-semibold text-[#695210]"
            : "border-[#d8e2eb] bg-white text-[#475467] hover:bg-accent",
        )}
      >
        <Star aria-hidden className={cn("size-4", filters.starredOnly && "fill-[#f5c242]")} />
        관심 공고
      </button>
      <button
        type="button"
        disabled={!active}
        onClick={() => onChange({ ...INITIAL_CALENDAR_FILTERS })}
        className="flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm text-[#526273] hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-40 disabled:hover:bg-transparent"
      >
        <RotateCcw aria-hidden className="size-4" />
        초기화
      </button>
      {resultCount !== undefined && (
        <p role="status" className="w-full text-xs text-[#667085]">
          {resultCount === 0
            ? "조건에 맞는 공고가 없습니다. 검색어나 필터를 변경해 주세요."
            : `조건에 맞는 공고 ${resultCount.toLocaleString("ko-KR")}개 · 선택한 월의 시작·마감 일정을 표시합니다.`}
        </p>
      )}
    </div>
  );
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
        className="appearance-none rounded bg-transparent pr-6 text-sm text-navy outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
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
