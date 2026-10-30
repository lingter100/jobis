import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "./constants";
import type { PostingFilters, PostingSort } from "./search";

export type PostingQuery = {
  keyword: string;
  filters: PostingFilters;
  sort: PostingSort;
  page: number;
};

/** 주소를 공유하거나 다시 열어도 허용된 검색 조건만 복원한다. */
export function parsePostingQuery(params: Pick<URLSearchParams, "get">): PostingQuery {
  const pick = (key: string, values: readonly string[]) => {
    const value = params.get(key) ?? "";
    return values.includes(value) ? value : "";
  };
  const page = Number(params.get("page") ?? "1");
  return {
    keyword: (params.get("q") ?? "").trim().slice(0, 100),
    filters: {
      category: pick("category", JOB_CATEGORIES),
      companyType: pick("companyType", COMPANY_TYPES),
      employmentType: pick("employmentType", EMPLOYMENT_TYPES),
      excludeClosed: params.get("closed") !== "1",
    },
    sort: (pick("sort", ["latest", "deadline", "company"]) || "latest") as PostingSort,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : 1,
  };
}

export function postingSearchHref(query: PostingQuery): string {
  const params = new URLSearchParams();
  if (query.keyword.trim()) params.set("q", query.keyword.trim().slice(0, 100));
  if (query.filters.category) params.set("category", query.filters.category);
  if (query.filters.companyType) params.set("companyType", query.filters.companyType);
  if (query.filters.employmentType) params.set("employmentType", query.filters.employmentType);
  if (!query.filters.excludeClosed) params.set("closed", "1");
  if (query.sort !== "latest") params.set("sort", query.sort);
  if (query.page > 1) params.set("page", String(query.page));
  return `/jobs/${params.size ? `?${params.toString()}` : ""}`;
}

/** 복귀 주소는 공고 목록으로만 제한하고 외부 URL·임의 경로·알 수 없는 필드를 버린다. */
export function postingReturnHref(value: string | null): string {
  if (!value?.startsWith("/") || value.startsWith("//")) return "/jobs/";
  try {
    const url = new URL(value, "https://jobis.invalid");
    if (url.origin !== "https://jobis.invalid" || !["/jobs", "/jobs/"].includes(url.pathname))
      return "/jobs/";
    return postingSearchHref(parsePostingQuery(url.searchParams));
  } catch {
    return "/jobs/";
  }
}
