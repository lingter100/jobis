import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";

/** 공고 검색창 + 추천 검색어 */
export function HomeSearchBar() {
  return (
    <form
      action={ROUTES.jobs}
      role="search"
      className="flex h-[66px] items-center gap-4 border-b-2 border-[#333] px-2"
    >
      <Search aria-hidden className="size-5 shrink-0 text-[#999]" />
      <input
        type="search"
        name="q"
        aria-label="채용공고 검색"
        placeholder="기업명, 직무명, 공고명을 검색하세요."
        className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-[#999]"
      />
      <button
        type="submit"
        className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white"
      >
        검색
      </button>
    </form>
  );
}
