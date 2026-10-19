import Link from "next/link";
import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_SEARCH_KEYWORDS } from "@/features/home/mocks/home";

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
        placeholder="기업명, 직무명, 공고명을 검색하세요."
        className="min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-[#999]"
      />
      <ul className="hidden items-center gap-2 lg:flex">
        {MOCK_SEARCH_KEYWORDS.map((keyword) => (
          <li key={keyword}>
            <Link
              href={ROUTES.jobs}
              className="rounded-full bg-ivory px-3 py-1.5 text-[13px] whitespace-nowrap text-[#555]"
            >
              {keyword}
            </Link>
          </li>
        ))}
      </ul>
    </form>
  );
}
