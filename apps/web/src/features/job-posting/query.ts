import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "./constants";
import type { PostingFilters, PostingSort } from "./search";

export type PostingQuery = {
  keyword: string;
  filters: PostingFilters;
  sort: PostingSort;
  page: number;
};

/** 주소를 공유하거나 다시 열어도 허용된 검색 조건만 복원한다. 필터는 같은 이름을 되풀이해 여러 값을 싣는다. */
export function parsePostingQuery(params: Pick<URLSearchParams, "get" | "getAll">): PostingQuery {
  // 선택한 순서와 관계없이 같은 조건이 같은 주소가 되도록 정해진 순서로 정리한다.
  const picks = (key: string, values: readonly string[]) => {
    const wanted = new Set(params.getAll(key));
    return values.filter((value) => wanted.has(value));
  };
  const sort = params.get("sort") ?? "";
  const page = Number(params.get("page") ?? "1");
  return {
    keyword: (params.get("q") ?? "").trim().slice(0, 100),
    filters: {
      categories: picks("category", JOB_CATEGORIES),
      companyTypes: picks("companyType", COMPANY_TYPES),
      employmentTypes: picks("employmentType", EMPLOYMENT_TYPES),
      excludeClosed: params.get("closed") !== "1",
    },
    sort: (["latest", "deadline", "company"].includes(sort) ? sort : "deadline") as PostingSort,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 100000 ? page : 1,
  };
}

export function postingSearchHref(query: PostingQuery): string {
  const params = new URLSearchParams();
  if (query.keyword.trim()) params.set("q", query.keyword.trim().slice(0, 100));
  query.filters.categories.forEach((value) => params.append("category", value));
  query.filters.companyTypes.forEach((value) => params.append("companyType", value));
  query.filters.employmentTypes.forEach((value) => params.append("employmentType", value));
  if (!query.filters.excludeClosed) params.set("closed", "1");
  if (query.sort !== "deadline") params.set("sort", query.sort);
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
