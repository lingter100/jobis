import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";

/** 공고 검색창 + 추천 검색어 */
export function HomeSearchBar() {
  return (
    <form
      action={ROUTES.jobs}
      role="search"
      className="flex h-9 items-center gap-2 rounded-md border border-[#e2e2de] pl-3 focus-within:border-[#1c1d22] hover:border-[#c9c9c4]"
    >
      <Search aria-hidden className="size-4 shrink-0 text-[#8a8c95]" />
      <input
        type="search"
        name="q"
        aria-label="채용공고 검색"
        placeholder="기업명, 직무명, 공고명을 검색하세요."
        className="min-w-0 flex-1 bg-transparent text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95]"
      />
      <button
        type="submit"
        className="h-full shrink-0 rounded-r-[5px] bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
      >
        검색
      </button>
    </form>
  );
}
