import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";

/** 공고 검색창 */
export function HomeSearchBar() {
  return (
    <form
      action={ROUTES.jobs}
      role="search"
      className="flex h-12 items-center gap-3 rounded-xl border border-[#bdc8df] bg-white py-1 pr-1 pl-4 focus-within:border-[#4355e9] focus-within:ring-2 focus-within:ring-[#4355e9]/15"
    >
      <Search aria-hidden className="size-5 shrink-0 text-[#82909f]" />
      <input
        type="search"
        name="q"
        aria-label="채용공고 검색"
        placeholder="기업명, 직무, 공고를 검색해 보세요"
        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#82909f]"
      />
      <button
        type="submit"
        className="h-full shrink-0 rounded-lg bg-[#4355e9] px-4 text-sm font-semibold text-white hover:bg-[#3445ce] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-w-28"
      >
        검색
      </button>
    </form>
  );
}
