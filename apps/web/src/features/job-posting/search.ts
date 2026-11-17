import type { JobPosition, JobPosting } from "./types";

/** 묶음마다 여러 값을 고를 수 있다. 빈 목록은 그 묶음을 거르지 않는다는 뜻이다. */
export type PostingFilters = {
  categories: string[];
  companyTypes: string[];
  employmentTypes: string[];
  excludeClosed: boolean;
};
export type PostingSort = "latest" | "deadline" | "company";
export const INITIAL_POSTING_FILTERS: PostingFilters = {
  categories: [],
  companyTypes: [],
  employmentTypes: [],
  excludeClosed: true,
};
export const POSTINGS_PER_PAGE = 30;

// 공식 영문명과 국내에서 통용되는 표기를 같은 검색어로 처리한다.
const COMPANY_NAME_ALIASES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<![a-z])(?:l[\s.·-]*g(?![a-z])|엘[\s.·-]*지)/g, "lg"],
  [/(?<![a-z])(?:s[\s.·-]*k(?![a-z])|에스[\s.·-]*케이)/g, "sk"],
  [/(?<![a-z])(?:k[\s.·-]*t(?![a-z])|케이[\s.·-]*티)/g, "kt"],
  [/(?<![a-z])(?:c[\s.·-]*j(?![a-z])|씨[\s.·-]*제이)/g, "cj"],
];

function normalizeSearchText(value: string) {
  let normalized = value.normalize("NFKC").toLowerCase();
  for (const [pattern, canonicalName] of COMPANY_NAME_ALIASES) {
    normalized = normalized.replace(pattern, canonicalName);
  }
  return normalized.replace(/[·._-]+/g, " ").trim();
}

/** 같은 묶음에서 고른 값은 하나만 맞아도 되고, 분야와 채용형태는 한 직무에서 함께 맞아야 한다. */
export function matchesPosition(position: JobPosition, filters: PostingFilters) {
  return (
    (!filters.categories.length || filters.categories.includes(position.category)) &&
    (!filters.employmentTypes.length ||
      (position.employmentTypes ?? [position.employmentType]).some((type) =>
        filters.employmentTypes.includes(type),
      ))
  );
}

/** 수시 공고는 가공된 마감 날짜 대신 원문의 수시 상태를 따른다. */
export function isPostingClosed(posting: JobPosting, now: number) {
  return !posting.isRolling && new Date(posting.endAt).getTime() < now;
}

/** 필터는 같은 직무에 함께 맞아야 다른 직무의 신입·분야가 섞이지 않는다. */
export function searchPostings(
  items: JobPosting[],
  filters: PostingFilters,
  keyword: string,
  sort: PostingSort,
  now: number,
) {
  const words = normalizeSearchText(keyword).split(/\s+/).filter(Boolean);
  return items
    .filter((posting) => {
      if (filters.excludeClosed && isPostingClosed(posting, now)) return false;
      if (filters.companyTypes.length && !filters.companyTypes.includes(posting.companyType))
        return false;
      if (
        (filters.categories.length || filters.employmentTypes.length) &&
        !posting.positions.some((position) => matchesPosition(position, filters))
      )
        return false;
      if (!words.length) return true;
      const text = normalizeSearchText(
        [
          posting.companyName,
          ...(posting.companySearchNames ?? []),
          posting.title,
          ...posting.positions
            .filter((position) => matchesPosition(position, filters))
            .map((position) => position.name),
          ...(posting.tags ?? []),
        ].join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => {
      const closed = Number(isPostingClosed(a, now)) - Number(isPostingClosed(b, now));
      if (closed) return closed;
      if (sort === "company")
        return a.companyName.localeCompare(b.companyName, "ko") || a.id.localeCompare(b.id);
      if (sort === "deadline") {
        const rolling = Number(Boolean(a.isRolling)) - Number(Boolean(b.isRolling));
        if (rolling) return rolling;
        const end = new Date(a.endAt).getTime() - new Date(b.endAt).getTime();
        if (end) return end;
      }
      return (
        new Date(b.startAt).getTime() - new Date(a.startAt).getTime() || a.id.localeCompare(b.id)
      );
    });
}
