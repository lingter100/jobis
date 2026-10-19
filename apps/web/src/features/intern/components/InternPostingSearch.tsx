"use client";

import { useMemo, useState } from "react";
import { RotateCw, Search } from "lucide-react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { InternPostingCard } from "@/features/intern/components/InternPostingCard";
import { INTERN_FILTERS, type InternFilterId } from "@/features/intern/constants";
import { COMPANY_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import { MOCK_INTERN_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { cn } from "@/lib/utils";

type InternFilterValues = Partial<Record<InternFilterId, string>>;

/** 인턴 공고 검색: 기업명·기업분류·직무 검색 + 인턴 맞춤 필터 + 목록 */
export function InternPostingSearch() {
  const [companyName, setCompanyName] = useState("");
  const [companyType, setCompanyType] = useState("");
  const [category, setCategory] = useState("");
  const [filters, setFilters] = useState<InternFilterValues>({});

  const postings = useMemo(() => {
    const keyword = companyName.trim();
    const selectedTags = Object.values(filters).filter(Boolean);
    return MOCK_INTERN_POSTINGS.filter((posting) => {
      if (keyword && !posting.companyName.includes(keyword)) return false;
      if (companyType && posting.companyType !== companyType) return false;
      if (category && !posting.positions.some((position) => position.category === category))
        return false;
      return selectedTags.every((tag) => posting.tags?.includes(tag));
    });
  }, [companyName, companyType, category, filters]);

  return (
    <>
      {/* 상단 띠 위로 겹쳐 올라오는 검색 상자 */}
      <div className="relative z-10 -mt-7 mb-10 flex flex-col rounded-lg border border-[#ddd] bg-white md:h-14 md:flex-row md:items-center">
        <label className="relative flex h-14 flex-1 flex-col justify-center pl-[52px]">
          <Search aria-hidden className="absolute top-4 left-4 size-6 text-[#999]" />
          <span className="text-[13px] text-[#555]">기업명</span>
          <input
            value={companyName}
            onChange={(event) => setCompanyName(event.target.value)}
            placeholder="기업명을 검색하세요"
            className="text-sm text-[#333] outline-none placeholder:text-[#999]"
          />
        </label>
        <span aria-hidden className="hidden h-8 w-px bg-[#eee] md:block" />
        <SearchSelect
          label="기업분류"
          placeholder="기업분류 선택"
          value={companyType}
          options={COMPANY_TYPES}
          onChange={setCompanyType}
          className="md:w-[266px]"
        />
        <span aria-hidden className="hidden h-8 w-px bg-[#eee] md:block" />
        <SearchSelect
          label="직무"
          placeholder="직무 선택"
          value={category}
          options={JOB_CATEGORIES}
          onChange={setCategory}
          className="md:w-[240px]"
        />
      </div>

      <section aria-labelledby="intern-filter-heading" className="mb-10">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="intern-filter-heading" className="text-base font-semibold text-[#333]">
            인턴 맞춤 필터 🌱
          </h2>
          <button
            type="button"
            onClick={() => setFilters({})}
            className="flex items-center gap-1 text-xs text-[#555] underline underline-offset-2"
          >
            <RotateCw aria-hidden className="size-3.5" />
            필터 재설정
          </button>
        </div>
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <div className="flex w-max items-center rounded-lg bg-[#f8f8f8] px-4 py-3 shadow-sm md:w-full">
            {INTERN_FILTERS.map((filter) => (
              <div key={filter.id} className="flex items-center">
                <NativeSelect
                  aria-label={filter.label}
                  value={filters[filter.id] ?? ""}
                  onChange={(event) =>
                    setFilters((prev) => ({ ...prev, [filter.id]: event.target.value }))
                  }
                  className={cn(
                    "mr-2 h-[36px] rounded-full border-[#eee] bg-white pl-3 text-sm text-[#555]",
                    filters[filter.id] && "border-primary text-primary",
                  )}
                >
                  <NativeSelectOption value="">{filter.label}</NativeSelectOption>
                  {filter.options.map((option) => (
                    <NativeSelectOption key={option} value={option}>
                      {option}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                {"dividerAfter" in filter && (
                  <span aria-hidden className="mr-4 ml-2 h-8 w-px bg-[#eee]" />
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="intern-list-heading">
        <h2 id="intern-list-heading" className="mb-4 text-base font-semibold text-[#333]">
          지원 가능한 인턴 공고 <span className="text-primary">{postings.length}</span>
        </h2>
        {postings.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {postings.map((posting) => (
              <li key={posting.id}>
                <InternPostingCard posting={posting} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-24 text-center text-sm text-muted-foreground">
            조건에 맞는 인턴 공고가 없어요.
          </p>
        )}
      </section>
    </>
  );
}

type SearchSelectProps = {
  label: string;
  placeholder: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  className?: string;
};

function SearchSelect({
  label,
  placeholder,
  value,
  options,
  onChange,
  className,
}: SearchSelectProps) {
  return (
    <label
      className={cn(
        "flex h-14 flex-col justify-center border-t border-[#eee] px-4 md:border-t-0",
        className,
      )}
    >
      <span className="text-[13px] text-[#555]">{label}</span>
      <NativeSelect
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          "h-auto min-w-[200px] border-0 p-0 pr-6 text-sm shadow-none focus-visible:ring-0",
          value ? "text-[#333]" : "text-[#999]",
        )}
      >
        <NativeSelectOption value="">{placeholder}</NativeSelectOption>
        {options.map((option) => (
          <NativeSelectOption key={option} value={option}>
            {option}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}
