"use client";

import { useMemo, useState } from "react";
import { RotateCw, Search, Star } from "lucide-react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { TrainingListItem } from "@/features/training/components/TrainingListItem";
import {
  HIRING_LINK_OPTIONS,
  TRAINING_COSTS,
  TRAINING_FORMATS,
  TRAINING_PERIODS,
} from "@/features/training/constants";
import { MOCK_TRAININGS } from "@/features/training/mocks/trainings";
import type { Training } from "@/features/training/types";
import { cn } from "@/lib/utils";

type Filters = {
  jobCategory: string;
  period: string;
  cost: string;
  format: string;
  hiringLink: string;
  bookmarkedOnly: boolean;
};

const INITIAL_FILTERS: Filters = {
  jobCategory: "",
  period: "",
  cost: "",
  format: "",
  hiringLink: "",
  bookmarkedOnly: false,
};

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function matchesPeriod(training: Training, period: string) {
  const months =
    (new Date(training.endDate).getTime() - new Date(training.startDate).getTime()) / MONTH_MS;
  if (period === "3개월 이하") return months <= 3;
  if (period === "3~6개월") return months > 3 && months <= 6;
  if (period === "6개월 이상") return months > 6;
  return true;
}

/** 직무 교육공고: 필터 + 검색 + 목록 */
export function TrainingSearch() {
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [keyword, setKeyword] = useState("");

  const trainings = useMemo(() => {
    const text = keyword.trim();
    return MOCK_TRAININGS.filter((training) => {
      if (text && !`${training.title} ${training.institution}`.includes(text)) return false;
      if (filters.jobCategory && training.jobCategory !== filters.jobCategory) return false;
      if (filters.period && !matchesPeriod(training, filters.period)) return false;
      if (filters.cost && training.cost !== filters.cost) return false;
      if (filters.format && training.format !== filters.format) return false;
      if (filters.hiringLink && training.hasHiringLink !== (filters.hiringLink === "채용 연계"))
        return false;
      // 즐겨찾기 목록은 API 연동 후 거른다.
      if (filters.bookmarkedOnly) return false;
      return true;
    });
  }, [filters, keyword]);

  const update = (patch: Partial<Filters>) => setFilters((prev) => ({ ...prev, ...patch }));

  return (
    <>
      <section className="mx-auto mt-6 max-w-[1200px]">
        <h2 className="sr-only">교육 필터</h2>
        <div className="flex flex-col-reverse gap-3 md:flex-row md:justify-between">
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
            <FilterSelect
              label="직무 분야"
              value={filters.jobCategory}
              options={JOB_CATEGORIES}
              onChange={(jobCategory) => update({ jobCategory })}
            />
            <FilterSelect
              label="교육 기간"
              value={filters.period}
              options={TRAINING_PERIODS}
              onChange={(period) => update({ period })}
            />
            <FilterSelect
              label="비용"
              value={filters.cost}
              options={TRAINING_COSTS}
              onChange={(cost) => update({ cost })}
            />
            <FilterSelect
              label="강의 형식"
              value={filters.format}
              options={TRAINING_FORMATS}
              onChange={(format) => update({ format })}
            />
            <FilterSelect
              label="채용 연계"
              value={filters.hiringLink}
              options={HIRING_LINK_OPTIONS}
              onChange={(hiringLink) => update({ hiringLink })}
            />
            <button
              type="button"
              aria-pressed={filters.bookmarkedOnly}
              onClick={() => update({ bookmarkedOnly: !filters.bookmarkedOnly })}
              className={cn(
                "flex h-10 shrink-0 items-center gap-1 rounded border border-[#ddd] px-3 text-sm whitespace-nowrap text-[#555]",
                filters.bookmarkedOnly && "border-primary text-primary",
              )}
            >
              <Star
                aria-hidden
                className={cn(
                  "size-5",
                  filters.bookmarkedOnly
                    ? "fill-[#ffc634] text-[#ffc634]"
                    : "fill-[#ddd] text-[#ddd]",
                )}
              />
              즐겨찾기
            </button>
            <button
              type="button"
              onClick={() => setFilters(INITIAL_FILTERS)}
              className="flex shrink-0 items-center gap-1 px-3 text-sm whitespace-nowrap text-[#999]"
            >
              <RotateCw aria-hidden className="size-4" />
              초기화
            </button>
          </div>
          <form
            role="search"
            onSubmit={(event) => event.preventDefault()}
            className="flex h-10 items-center gap-2 rounded bg-[#f4f4f4] px-4 md:w-[300px] lg:w-[360px]"
          >
            <label htmlFor="training-keyword" className="sr-only">
              교육명, 기관명 검색
            </label>
            <input
              id="training-keyword"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="교육명, 기관명을 검색하세요."
              className="w-full bg-transparent text-sm outline-none placeholder:text-[#999]"
            />
            <button type="submit" aria-label="검색">
              <Search aria-hidden className="size-5 text-[#999]" />
            </button>
          </form>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px]">
        <h2 className="my-6 text-[15px] font-semibold">
          <span className="text-[#333]">지원 가능한 교육</span>
          <span className="ml-1 text-primary">{trainings.length}</span>
        </h2>
        {trainings.length > 0 ? (
          <ul className="mx-auto flex max-w-[940px] flex-col gap-3">
            {trainings.map((training) => (
              <li key={training.id}>
                <TrainingListItem training={training} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-24 text-center text-sm text-muted-foreground">
            조건에 맞는 교육이 없어요.
          </p>
        )}
      </section>
    </>
  );
}

type FilterSelectProps = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
};

function FilterSelect({ label, value, options, onChange }: FilterSelectProps) {
  return (
    <div className="shrink-0">
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-10 rounded border-[#ddd] bg-white pr-9 pl-4 text-sm text-[#555]",
          value && "border-primary text-primary",
        )}
      >
        <NativeSelectOption value="">{label}</NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {option}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}
