"use client";

import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { useJobPostings } from "@/features/job-posting/api";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { formatShortDeadline } from "@/lib/date";

/** "○○에 관심 있는 ○○ 취준생을 위한 공고 추천" */
export function RecommendSection() {
  const fetched = useJobPostings();
  return (
    <section aria-labelledby="recommend-heading">
      <div className="flex items-end justify-between">
        <h2 id="recommend-heading" className="text-2xl leading-[34px] font-bold text-[#333]">
          채용공고 둘러보기
        </h2>
        <Link href={ROUTES.jobs} className="text-sm text-primary underline">
          전체 공고
        </Link>
      </div>

      <FavoritesNotice />
      {fetched.status !== "ready" && (
        <p
          role={fetched.status === "error" ? "alert" : "status"}
          className="py-6 text-sm text-[#777]"
        >
          {fetched.status === "error" ? fetched.message : "채용공고를 불러오는 중입니다…"}
        </p>
      )}
      {fetched.status === "ready" && fetched.data.items.length === 0 && (
        <p className="py-6 text-sm text-[#777]">현재 표시할 채용공고가 없습니다.</p>
      )}
      <div className="mt-6 flex gap-6">
        <ul className="grid flex-1 grid-cols-2 gap-6 lg:grid-cols-3">
          {(fetched.status === "ready" ? fetched.data.items.slice(0, 6) : []).map((posting) => (
            <li key={posting.id} className="relative">
              <Link
                href={ROUTES.jobView(posting.id)}
                className="relative flex h-[200px] flex-col rounded-lg border border-[#ddd] p-5 hover:border-primary"
              >
                <CompanyLogo companyName={posting.companyName} className="size-10 text-lg" />
                <div className="mt-3 flex gap-1">
                  {[posting.companyType, ...posting.employmentTypes].map((tag) => (
                    <span key={tag} className="rounded bg-accent px-2 py-0.5 text-xs text-primary">
                      {tag}
                    </span>
                  ))}
                </div>
                <p className="mt-2 text-[15px] font-bold text-[#333]">{posting.companyName}</p>
                <p className="truncate text-sm text-[#555]">{posting.title}</p>
                <p className="text-sm text-[#555]">
                  {posting.isRolling ? "상시채용" : formatShortDeadline(posting.endAt)}
                </p>
              </Link>
              <div className="absolute top-3 right-3">
                <FavoriteButton postingId={posting.id} compact />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
