"use client";

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, RotateCw, Search, X } from "lucide-react";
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
    <div className="py-4 md:py-5">
      <FavoritesNotice />
      <div className="mb-3">
        <h2 className="text-2xl font-bold tracking-tight text-[#283746]">채용공고</h2>
        <p className="mt-1 text-xs text-[#728093] sm:text-sm">
          관심 있는 기업과 직무를 찾아, 지원할 공고를 살펴보세요.
        </p>
      </div>
      <form
        role="search"
        aria-label="채용공고 검색"
        className="flex max-w-2xl gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ keyword: query.trim(), page: 1 }, false);
        }}
      >
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden className="absolute top-3 left-3.5 size-5 text-[#8a98a7]" />
          <input
            aria-label="기업명·공고명·직무 검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            maxLength={100}
            placeholder="기업명, 공고명, 직무로 검색"
            className="h-11 w-full rounded-lg border border-[#d8e0e8] bg-white pr-3 pl-11 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
          />
        </div>
        <button
          className="rounded-lg bg-primary px-5 text-sm font-semibold text-white"
          type="submit"
        >
          검색
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2 py-3">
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
          onClick={() => {
            setQuery("");
            router.replace("/jobs/", { scroll: false });
          }}
          className="ml-1 flex items-center gap-1 py-2 text-xs text-[#667085] hover:text-primary"
        >
          <RotateCw aria-hidden className="size-3.5" />
          초기화
        </button>
      </div>
      {(keyword || filters.category || filters.companyType || filters.employmentType) && (
        <div aria-label="적용한 검색 조건" className="mb-3 flex flex-wrap gap-2">
          {keyword && (
            <button
              type="button"
              aria-label={`검색어 ${keyword} 해제`}
              onClick={() => {
                setQuery("");
                navigate({ keyword: "", page: 1 });
              }}
              className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full border border-primary/20 bg-accent px-3 text-sm text-primary"
            >
              <span className="truncate">검색어: {keyword}</span>
              <X aria-hidden className="size-3.5 shrink-0" />
            </button>
          )}
          {(
            [
              ["category", "직무"],
              ["companyType", "기업형태"],
              ["employmentType", "채용형태"],
            ] as const
          ).map(
            ([key, label]) =>
              filters[key] && (
                <button
                  key={key}
                  type="button"
                  aria-label={`${label} ${filters[key]} 해제`}
                  onClick={() => update({ [key]: "" })}
                  className="inline-flex min-h-9 items-center gap-2 rounded-full border border-primary/20 bg-accent px-3 text-sm text-primary"
                >
                  {filters[key]}
                  <X aria-hidden className="size-3.5" />
                </button>
              ),
          )}
        </div>
      )}
      <div
        id="posting-results"
        className="flex scroll-mt-20 flex-wrap items-center justify-between gap-3 border-t border-[#e5e9ef] pt-3 pb-3 text-sm"
      >
        <h2
          aria-live="polite"
          className="min-w-0 text-base font-semibold break-words text-[#344054]"
        >
          {keyword && <span className="font-semibold">‘{keyword}’ </span>}
          {state.status === "ready" ? (
            <>
              공고 <strong className="text-primary">{postings.length.toLocaleString()}</strong>건
            </>
          ) : (
            "채용공고"
          )}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-[#667085]">
            마감 공고 제외
            <Switch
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
            className="min-h-10 rounded-lg border border-[#d8e0e8] bg-white px-3 text-sm text-[#344054]"
          >
            <option value="latest">접수 시작일순</option>
            <option value="deadline">마감 임박순</option>
            <option value="company">기업명순</option>
          </select>
        </div>
      </div>
      {state.status === "loading" ? (
        <div role="status" className="space-y-3">
          <p className="py-4 text-sm text-[#728093]">채용공고를 불러오고 있어요.</p>
          {Array.from({ length: 4 }, (_, index) => (
            <div
              key={index}
              className="h-32 animate-pulse rounded-xl border border-[#e5e9ef] bg-[#f4f6f8]"
            />
          ))}
        </div>
      ) : state.status === "error" ? (
        <div className="rounded-2xl border border-[#e5e9ef] bg-white px-5 py-10 text-center sm:py-14">
          <div role="alert" className="mx-auto max-w-md">
            <p className="text-lg font-semibold text-[#344054]">공고를 불러오지 못했어요</p>
            <p className="mt-2 text-sm leading-relaxed text-[#475467]">{state.message}</p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            다시 불러오기
          </button>
        </div>
      ) : visible.length ? (
        <>
          <ul aria-label="채용공고 목록" className="flex flex-col gap-2">
            {enriched.map((posting) => (
              <li key={posting.id}>
                <JobPostingListItem
                  posting={posting}
                  returnHref={postingSearchHref({ ...search, page: currentPage })}
                  matchedPositions={
                    filters.category || filters.employmentType
                      ? posting.positions.filter((position) => matchesPosition(position, filters))
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
          <div className="mt-6 text-center text-xs text-[#82909f]">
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
                className="rounded-lg border p-2.5 disabled:opacity-30"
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
                    className={`size-9 rounded-lg text-sm ${number === currentPage ? "bg-primary font-bold text-white" : "border bg-white text-[#667085]"}`}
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
                className="rounded-lg border p-2.5 disabled:opacity-30"
              >
                <ChevronRight className="size-4" />
              </button>
            </nav>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-[#e5e9ef] bg-white py-20 text-center">
          <p className="font-semibold text-[#344054]">조건에 맞는 공고가 없어요</p>
          <p className="mt-2 text-sm text-[#82909f]">검색어를 줄이거나 필터를 변경해 보세요.</p>
        </div>
      )}
      {state.status === "ready" && (
        <p className="mt-5 text-xs leading-5 text-[#98a2b3]">
          수집된 공고 기준이며, 실제 지원 가능 여부와 접수 일정은 채용 사이트에서 확인해 주세요.
        </p>
      )}
    </div>
  );
}
function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
}) {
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
