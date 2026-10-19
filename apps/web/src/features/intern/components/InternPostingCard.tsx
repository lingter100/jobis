"use client";

import { useState } from "react";
import Link from "next/link";
import { Star } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

type InternPostingCardProps = {
  posting: JobPosting;
};

/** 지원 가능한 인턴 공고 한 건: 로고 | 기업·공고명·모집직무·마감일·조회수 + 특징 태그, 우상단 즐겨찾기 */
export function InternPostingCard({ posting }: InternPostingCardProps) {
  // 즐겨찾기 저장은 API 연동 시 붙인다. 지금은 화면 상태만 바꾼다.
  const [bookmarked, setBookmarked] = useState(false);
  const [firstPosition, ...restPositions] = posting.positions;

  return (
    <div className="relative rounded-lg border border-[#eee] hover:border-[#ddd] md:min-h-[180px]">
      <Link href={ROUTES.jobDetail(posting.id)} className="block px-4 pt-4 pb-[19px]">
        <div className="mb-4 flex pr-8">
          <div className="mr-4 flex w-16 shrink-0 items-center justify-center md:w-[106px]">
            <CompanyLogo companyName={posting.companyName} className="size-16 text-xl md:size-20" />
          </div>
          <div className="min-w-0 text-[13px]">
            <p className="text-[15px] font-semibold text-[#333]">{posting.companyName}</p>
            <p className="mb-1 text-[#777]">{posting.title}</p>
            {firstPosition && (
              <p className="flex items-center">
                <span className="mr-2 shrink-0 text-[#333]">모집직무</span>
                <span className="mr-1.5 truncate text-[#777]">{firstPosition.name}</span>
                {restPositions.length > 0 && (
                  <span className="shrink-0 text-[#333]">+{restPositions.length}</span>
                )}
              </p>
            )}
            <p>
              <span className="mr-2 text-[#333]">마감일</span>
              <span className="text-[#777]">~ {formatDateTime(posting.endAt)}</span>
            </p>
            <p>
              <span className="mr-2 text-[#333]">조회수</span>
              <span className="text-[#777]">{posting.viewCount}</span>
            </p>
          </div>
        </div>
        {posting.tags && posting.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1">
            {posting.tags.map((tag) => (
              <li key={tag} className="rounded bg-accent px-2 py-0.5 text-sm text-primary">
                {tag}
              </li>
            ))}
          </ul>
        )}
      </Link>
      <button
        type="button"
        aria-pressed={bookmarked}
        aria-label={bookmarked ? "즐겨찾기 해제" : "즐겨찾기"}
        onClick={() => setBookmarked((prev) => !prev)}
        className="absolute top-[18px] right-[22px] flex size-[30px] items-center justify-center"
      >
        <Star
          aria-hidden
          className={cn(
            "size-6",
            bookmarked ? "fill-[#ffc634] text-[#ffc634]" : "fill-[#ddd] text-[#ddd]",
          )}
        />
      </button>
    </div>
  );
}
