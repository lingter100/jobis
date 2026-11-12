import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_THEME_CURATIONS } from "@/features/home/mocks/home";

export function ThemeExploreSection() {
  return (
    <section aria-labelledby="theme-heading">
      <Link href={ROUTES.comingSoon} className="inline-flex items-center gap-1">
        <h2 id="theme-heading" className="text-[15px] font-semibold text-[#1c1d22]">
          테마별 기업 탐색
        </h2>
        <ChevronRight aria-hidden className="size-6 text-[#8a8c95]" />
      </Link>

      <ul className="mt-6 grid grid-cols-2 gap-6">
        {MOCK_THEME_CURATIONS.map((theme) => (
          <li key={theme.id}>
            <Link
              href={ROUTES.comingSoon}
              className="block overflow-hidden rounded-md border border-[#e2e2de]"
            >
              <p className="px-6 py-3 text-[15px] font-semibold text-[#1c1d22]">{theme.heading}</p>
              <div className="flex items-center gap-4 bg-[#f6f6f4] px-6 py-6">
                <span aria-hidden className="size-14 shrink-0 rounded-full border bg-white" />
                <div className="flex-1">
                  <p className="text-sm text-[#1c1d22]">{theme.title}</p>
                  <p className="text-sm text-[#8a8c95]">{theme.description}</p>
                </div>
                <span className="flex size-8 items-center justify-center rounded-full border bg-white">
                  <ArrowRight aria-hidden className="size-4 text-[#8a8c95]" />
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
