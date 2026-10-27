import Link from "next/link";
import { Building2, CalendarDays, UserRound } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime, formatDeadline } from "@/lib/date";

type JobPostingListItemProps = {
  posting: JobPosting;
};

/** 공고 목록 한 줄. PC: 로고 | 공고 정보 | 기업형태·채용형태 | 남은 기간, 모바일: 로고 | 기업·직무·마감일 */
export function JobPostingListItem({ posting }: JobPostingListItemProps) {
  const names = [...new Set(posting.positions.map((position) => position.name))].filter(
    (name) => name !== posting.title,
  );
  const positionNames = names.length
    ? `${names.slice(0, 3).join(" · ")}${names.length > 3 ? ` 외 ${names.length - 3}개 직무` : ""}`
    : [...new Set(posting.positions.map((position) => position.category))].join(" · ") ||
      "모집 직무 상세에서 확인";

  return (
    <div className="relative">
      <Link
        href={ROUTES.jobView(posting.id)}
        className="flex items-center gap-4 border-b border-[#eee] py-4 pr-11 md:min-h-[151px] md:gap-0 md:rounded-lg md:border md:border-[#ddd] md:bg-white md:py-6 md:pr-11 md:hover:border-primary"
      >
        <div className="flex shrink-0 justify-center md:w-[113px]">
          <CompanyLogo
            companyName={posting.companyName}
            className="h-12 w-[84px] text-lg md:size-14"
          />
        </div>

        <div className="min-w-0 flex-1 md:pr-4">
          <p className="text-base font-semibold text-[#333] md:text-xs md:font-normal md:text-[#555]">
            {posting.companyName}
          </p>
          <p className="mt-1 line-clamp-2 text-sm font-bold text-[#333] md:truncate md:text-[17px]">
            {posting.title}
          </p>
          <p className="truncate text-[13px] text-[#555] md:mt-1 md:text-sm">{positionNames}</p>
          <p className="flex items-center gap-1.5 text-[13px] text-[#555] md:mt-2 md:text-xs">
            <CalendarDays aria-hidden className="hidden size-4 text-[#999] md:block" />
            <span className="md:hidden">
              {posting.isRolling ? "채용 시 마감" : `~ ${formatDateTime(posting.endAt)}`}
            </span>
            <span className="hidden md:inline">
              {posting.tags?.includes("시작일 미표기")
                ? "시작일 미표기"
                : formatDateTime(posting.startAt)}{" "}
              ~ {posting.isRolling ? "채용 시 마감" : formatDateTime(posting.endAt)}
            </span>
          </p>
        </div>

        <div className="hidden w-[136px] shrink-0 flex-col gap-1 text-xs text-[#333] md:flex">
          <span className="flex items-center gap-1.5">
            <Building2 aria-hidden className="size-4 text-[#bbb]" />
            {posting.companyType}
          </span>
          <span className="flex items-center gap-1.5">
            <UserRound aria-hidden className="size-4 text-[#bbb]" />
            {posting.employmentTypes.join(", ") || "채용형태 미표기"}
          </span>
        </div>
        <p className="hidden w-[133px] shrink-0 pr-6 text-right text-sm text-[#555] md:block">
          {posting.isRolling ? "상시채용" : formatDeadline(posting.endAt)}
        </p>
      </Link>
      <div className="absolute top-3 right-2">
        <FavoriteButton postingId={posting.id} compact />
      </div>
    </div>
  );
}
