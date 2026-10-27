"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RotateCw } from "lucide-react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { JobPostingListItem } from "@/features/job-posting/components/JobPostingListItem";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import { useJobPostings } from "@/features/job-posting/api";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import type { JobPosting } from "@/features/job-posting/types";

type Filters = {
  category: string;
  companyType: string;
  employmentType: string;
  excludeClosed: boolean;
};

const INITIAL_FILTERS: Filters = {
  category: "",
  companyType: "",
  employmentType: "",
  excludeClosed: false,
};

function matches(posting: JobPosting, filters: Filters, keyword: string, now: number) {
  if (keyword) {
    const text = [posting.companyName, posting.title, ...posting.positions.map((p) => p.name)].join(
      " ",
    );
    if (!text.includes(keyword)) return false;
  }
  if (filters.category && !posting.positions.some((p) => p.category === filters.category))
    return false;
  if (filters.companyType && posting.companyType !== filters.companyType) return false;
  if (
    filters.employmentType &&
    !posting.employmentTypes.some((type) => type === filters.employmentType)
  ) {
    return false;
  }
  if (filters.excludeClosed && new Date(posting.endAt).getTime() < now) return false;
  return true;
}

/** 저장 대상은 실제 공고 ID만 사용한다. 목록 검색 고도화는 별도 작업에서 이어간다. */
export function JobPostingSearch() {
  const keyword = useSearchParams().get("q")?.trim() ?? "";
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [now] = useState(() => Date.now());
  const [visibleCount, setVisibleCount] = useState(50);
  const fetched = useJobPostings();

  const postings = useMemo(
    () =>
      fetched.status === "ready"
        ? fetched.data.items.filter((posting) => matches(posting, filters, keyword, now))
        : [],
    [fetched, filters, keyword, now],
  );

  const update = (patch: Partial<Filters>) => setFilters((prev) => ({ ...prev, ...patch }));

  return (
    <>
      <FavoritesNotice />
      {fetched.status !== "ready" && (
        <p
          role={fetched.status === "error" ? "alert" : "status"}
          className="py-5 text-sm text-[#777]"
        >
          {fetched.status === "error" ? fetched.message : "공고를 불러오는 중입니다…"}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 py-5 md:py-10">
        <FilterSelect
          label="직무"
          value={filters.category}
          options={JOB_CATEGORIES}
          onChange={(category) => update({ category })}
        />
        <FilterSelect
          label="기업형태"
          value={filters.companyType}
          options={COMPANY_TYPES}
          onChange={(companyType) => update({ companyType })}
        />
        <FilterSelect
          label="채용형태"
          value={filters.employmentType}
          options={EMPLOYMENT_TYPES}
          onChange={(employmentType) => update({ employmentType })}
        />
        <button
          type="button"
          onClick={() => setFilters(INITIAL_FILTERS)}
          className="ml-1 flex items-center gap-1 text-xs text-[#555] underline underline-offset-2"
        >
          <RotateCw aria-hidden className="size-3.5" />
          전체 재설정
        </button>
      </div>

      <div className="flex items-center justify-between pb-3 text-sm">
        <p className="text-[#333]">
          {keyword && <span className="font-semibold">‘{keyword}’ </span>}
          공고 <span className="font-semibold text-primary">{postings.length}</span>건
        </p>
        <label className="flex items-center gap-2 text-[#555]">
          마감 공고 제외
          <Switch
            checked={filters.excludeClosed}
            onCheckedChange={(excludeClosed) => update({ excludeClosed })}
          />
        </label>
      </div>

      {postings.length > 0 ? (
        <ul className="flex flex-col md:gap-3">
          {postings.slice(0, visibleCount).map((posting) => (
            <li key={posting.id}>
              <JobPostingListItem posting={posting} />
            </li>
          ))}
        </ul>
      ) : fetched.status === "ready" ? (
        <p className="py-24 text-center text-sm text-muted-foreground">
          조건에 맞는 공고가 없어요.
        </p>
      ) : null}
      {visibleCount < postings.length && (
        <button
          type="button"
          className="mt-4 w-full rounded-md border border-[#ddd] py-3 text-primary"
          onClick={() => setVisibleCount((count) => count + 50)}
        >
          공고 더 보기
        </button>
      )}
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
    <NativeSelect
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-9 rounded-full border-[#ddd] bg-white pl-4 text-[13px]"
    >
      <NativeSelectOption value="">{label}</NativeSelectOption>
      {options.map((option) => (
        <NativeSelectOption key={option} value={option}>
          {option}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
