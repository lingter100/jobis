import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";

/** 공고 검색창 + 추천 검색어 */
export function HomeSearchBar() {
  return (
    <form
      action={ROUTES.jobs}
      role="search"
      className="flex h-14 items-center gap-3 rounded-xl border border-[#d8e2eb] bg-white px-3 shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 md:h-16 md:px-4"
    >
      <Search aria-hidden className="size-5 shrink-0 text-[#82909f]" />
      <input
        type="search"
        name="q"
        aria-label="채용공고 검색"
        placeholder="기업명, 직무, 공고 검색"
        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#82909f]"
      />
      <button
        type="submit"
        className="min-h-10 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        검색
      </button>
    </form>
  );
}
