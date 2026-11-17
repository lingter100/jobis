"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Search,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useJobPostings, usePostingMetadata, type FetchState } from "@/features/job-posting/api";
import type { JobPosting } from "@/features/job-posting/types";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { JobPostingListItem } from "@/features/job-posting/components/JobPostingListItem";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  POSTINGS_PER_PAGE,
  searchPostings,
  matchesPosition,
  type PostingFilters,
  type PostingSort,
} from "../search";
import { parsePostingQuery, postingSearchHref, type PostingQuery } from "../query";

export function JobPostingSearch() {
  const search = parsePostingQuery(useSearchParams());
  const state = useJobPostings();
  return <PostingResults key={search.keyword} search={search} state={state} />;
}

/** 실제 공고 API만 사용하며 조회 실패를 빈 결과로 표시하지 않는다. */
function PostingResults({
  search,
  state,
}: {
  search: PostingQuery;
  state: FetchState<{ items: JobPosting[]; total: number }>;
}) {
  const router = useRouter();
  const { keyword, filters, sort, page } = search;
  const [query, setQuery] = useState(keyword);
  const [now] = useState(() => Date.now());
  const postings = useMemo(
    () =>
      state.status === "ready" ? searchPostings(state.data.items, filters, keyword, sort, now) : [],
    [state, filters, keyword, sort, now],
  );
  const pages = Math.max(1, Math.ceil(postings.length / POSTINGS_PER_PAGE));
  const currentPage = Math.min(page, pages);
  const start = (currentPage - 1) * POSTINGS_PER_PAGE;
  const visible = postings.slice(start, start + POSTINGS_PER_PAGE);
  const enriched = usePostingMetadata(visible);
  const navigate = (patch: Partial<PostingQuery>, replace = true) => {
    const href = postingSearchHref({ ...search, ...patch });
    if (replace) router.replace(href, { scroll: false });
    else router.push(href, { scroll: false });
  };
  const update = (patch: Partial<PostingFilters>) =>
    navigate({ filters: { ...filters, ...patch }, page: 1 });
  const goToPage = (next: number) => {
    navigate({ page: next }, false);
    document
      .getElementById("posting-results")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const firstPage = Math.max(1, Math.min(currentPage - 2, pages - 4));
  return (
    <div className="px-5 pt-5 pb-16">
      <FavoritesNotice />
      <header className="pt-1 sm:pt-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-4 sm:gap-x-6 sm:gap-y-5">
          <div>
            <h1 className="text-[15px] font-semibold text-[#1c1d22]">채용공고</h1>
            <p className="mt-1 text-[13px] leading-6 text-[#5c5e68]">
              관심 있는 기업과 직무의 공고를 찾아보세요.
            </p>
          </div>
          <Link
            href={ROUTES.recommend}
            className="inline-flex h-9 w-fit items-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold whitespace-nowrap text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            <Sparkles aria-hidden className="size-4" />
            AI 맞춤 추천
          </Link>
          <form
            role="search"
            aria-label="채용공고 검색"
            className="col-span-2 flex h-9 min-w-0 items-center rounded-md border border-[#e2e2de] bg-white focus-within:border-[#1c1d22] hover:border-[#c9c9c4]"
            onSubmit={(event) => {
              event.preventDefault();
              navigate({ keyword: query.trim(), page: 1 }, false);
            }}
          >
            <div className="relative flex min-w-0 flex-1 items-center">
              <Search aria-hidden className="ml-3 size-4 shrink-0 text-[#8a8c95]" />
              <input
                aria-label="기업명·공고명·직무 검색"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                maxLength={100}
                placeholder="기업명, 공고명, 직무로 검색"
                type="search"
                className="min-w-0 flex-1 bg-transparent px-2.5 text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95]"
              />
            </div>
            <button
              className="h-full shrink-0 rounded-r-[5px] bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
              type="submit"
            >
              검색
            </button>
          </form>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-2 pt-3 pb-4">
        <FilterSelect
          icon={BriefcaseBusiness}
          label="직무"
          value={filters.categories[0] ?? ""}
          options={JOB_CATEGORIES}
          onChange={(category) => update({ categories: category ? [category] : [] })}
        />
        <FilterSelect
          icon={Building2}
          label="기업형태"
          value={filters.companyTypes[0] ?? ""}
          options={COMPANY_TYPES}
          onChange={(companyType) => update({ companyTypes: companyType ? [companyType] : [] })}
        />
        <FilterSelect
          icon={CalendarDays}
          label="채용형태"
          value={filters.employmentTypes[0] ?? ""}
          options={EMPLOYMENT_TYPES}
          onChange={(employmentType) =>
            update({ employmentTypes: employmentType ? [employmentType] : [] })
          }
        />
        <button
          type="button"
          onClick={() => {
            setQuery("");
            router.replace("/jobs/", { scroll: false });
          }}
          className="ml-1 flex h-9 items-center gap-1.5 px-2 text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
        >
          <RotateCw aria-hidden className="size-3.5" />
          초기화
        </button>
      </div>
      {(keyword ||
        filters.categories.length > 0 ||
        filters.companyTypes.length > 0 ||
        filters.employmentTypes.length > 0) && (
        <div aria-label="적용한 검색 조건" className="mb-3 flex flex-wrap gap-2">
          {keyword && (
            <button
              type="button"
              aria-label={`검색어 ${keyword} 해제`}
              onClick={() => {
                setQuery("");
                navigate({ keyword: "", page: 1 });
              }}
              className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full bg-[#f1f1ee] px-2.5 text-xs text-[#1c1d22] hover:bg-[#ececea]"
            >
              <span className="truncate">검색어: {keyword}</span>
              <X aria-hidden className="size-3.5 shrink-0" />
            </button>
          )}
          {(
            [
              ["categories", "직무"],
              ["companyTypes", "기업형태"],
              ["employmentTypes", "채용형태"],
            ] as const
          ).map(
            ([key, label]) =>
              filters[key].length > 0 && (
                <button
                  key={key}
                  type="button"
                  aria-label={`${label} ${filters[key].join(", ")} 해제`}
                  onClick={() => update({ [key]: [] })}
                  className="inline-flex h-7 items-center gap-1.5 rounded-full bg-[#f1f1ee] px-2.5 text-xs text-[#1c1d22] hover:bg-[#ececea]"
                >
                  {filters[key].join(", ")}
                  <X aria-hidden className="size-3.5" />
                </button>
              ),
          )}
        </div>
      )}
      <div
        id="posting-results"
        className="flex scroll-mt-20 flex-wrap items-center justify-between gap-3 border-t border-[#ececea] py-3 text-sm"
      >
        <h2
          aria-live="polite"
          className="min-w-0 text-[13px] font-semibold break-words text-[#5c5e68]"
        >
          {keyword && <span className="font-semibold">‘{keyword}’ </span>}
          {state.status === "ready" ? (
            <>
              공고 <strong className="text-[#1c1d22]">{postings.length.toLocaleString()}</strong>건
            </>
          ) : (
            "채용공고"
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#5c5e68]">
            마감 공고 제외
            <Switch
              className="data-[state=checked]:bg-[#1c1d22]"
              checked={filters.excludeClosed}
              onCheckedChange={(excludeClosed) => update({ excludeClosed })}
            />
          </label>
          <select
            aria-label="공고 정렬"
            value={sort}
            onChange={(event) => {
              navigate({ sort: event.target.value as PostingSort, page: 1 });
            }}
            className="h-9 rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          >
            <option value="latest">접수 시작일순</option>
            <option value="deadline">마감 임박순</option>
            <option value="company">기업명순</option>
          </select>
        </div>
      </div>
      {state.status === "loading" ? (
        <div role="status" className="space-y-3">
          <p className="py-4 text-[13px] text-[#8a8c95]">채용공고를 불러오고 있어요.</p>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="h-24 animate-pulse rounded-md bg-[#f6f6f4]" />
          ))}
        </div>
      ) : state.status === "error" ? (
        <div className="border-t border-[#ececea] px-5 py-16 text-center">
          <div role="alert" className="mx-auto max-w-md">
            <p className="text-[15px] font-semibold text-[#1c1d22]">공고를 불러오지 못했어요</p>
            <p className="mt-2 text-[13px] leading-6 text-[#5c5e68]">{state.message}</p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            다시 불러오기
          </button>
        </div>
      ) : visible.length ? (
        <>
          <ul aria-label="채용공고 목록" className="flex flex-col border-t border-[#ececea]">
            {enriched.map((posting) => (
              <li key={posting.id}>
                <JobPostingListItem
                  variant="search"
                  posting={posting}
                  returnHref={postingSearchHref({ ...search, page: currentPage })}
                  matchedPositions={
                    filters.categories.length || filters.employmentTypes.length
                      ? posting.positions.filter((position) => matchesPosition(position, filters))
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
          <div className="mt-6 text-center text-xs text-[#8a8c95]">
            {(start + 1).toLocaleString()}–
            {Math.min(start + POSTINGS_PER_PAGE, postings.length).toLocaleString()} /{" "}
            {postings.length.toLocaleString()}건
          </div>
          {pages > 1 && (
            <nav
              aria-label="채용공고 페이지"
              className="mt-3 flex items-center justify-center gap-1.5"
            >
              <button
                type="button"
                aria-label="이전 페이지"
                disabled={currentPage === 1}
                onClick={() => goToPage(currentPage - 1)}
                className="flex size-8 items-center justify-center rounded-md border border-[#d8d8d4] hover:bg-[#f6f6f4] disabled:opacity-30"
              >
                <ChevronLeft className="size-4" />
              </button>
              {Array.from({ length: Math.min(5, pages) }, (_, index) => firstPage + index).map(
                (number) => (
                  <button
                    key={number}
                    type="button"
                    aria-current={number === currentPage ? "page" : undefined}
                    onClick={() => goToPage(number)}
                    className={`size-8 rounded-md text-[13px] ${number === currentPage ? "bg-[#ececea] font-semibold text-[#1c1d22]" : "text-[#5c5e68] hover:bg-[#f4f4f2]"}`}
                  >
                    {number}
                  </button>
                ),
              )}
              <button
                type="button"
                aria-label="다음 페이지"
                disabled={currentPage === pages}
                onClick={() => goToPage(currentPage + 1)}
                className="flex size-8 items-center justify-center rounded-md border border-[#d8d8d4] hover:bg-[#f6f6f4] disabled:opacity-30"
              >
                <ChevronRight className="size-4" />
              </button>
            </nav>
          )}
        </>
      ) : (
        <div className="border-t border-[#ececea] py-16 text-center">
          <p className="text-[15px] font-semibold text-[#1c1d22]">조건에 맞는 공고가 없어요</p>
          <p className="mt-2 text-[13px] text-[#5c5e68]">검색어를 줄이거나 필터를 변경해 보세요.</p>
        </div>
      )}
      {state.status === "ready" && (
        <p className="mt-5 text-xs leading-5 text-[#8a8c95]">
          수집된 공고 기준이며, 실제 지원 가능 여부와 접수 일정은 채용 사이트에서 확인해 주세요.
        </p>
      )}
    </div>
  );
}
function FilterSelect({
  icon: Icon,
  label,
  value,
  options,
  onChange,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <Icon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 z-10 size-3.5 -translate-y-1/2 text-[#8a8c95]"
      />
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 min-w-28 rounded-md border-[#e2e2de] bg-white pl-8 text-[13px]"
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
