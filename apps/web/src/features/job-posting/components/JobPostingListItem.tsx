import Link from "next/link";
import { Building2, CalendarDays, UserRound } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting, JobPosition } from "@/features/job-posting/types";
import { formatDateTime, formatDeadline } from "@/lib/date";

type JobPostingListItemProps = {
  posting: JobPosting;
  returnHref?: string;
  matchedPositions?: JobPosition[];
};

/** 공고 목록 한 줄. PC: 로고 | 공고 정보 | 기업형태·채용형태 | 남은 기간, 모바일: 로고 | 기업·직무·마감일 */
export function JobPostingListItem({
  posting,
  returnHref,
  matchedPositions,
}: JobPostingListItemProps) {
  const positions = matchedPositions ?? posting.positions;
  const employmentTypes = matchedPositions
    ? [
        ...new Set(
          positions.flatMap((position) => position.employmentTypes ?? [position.employmentType]),
        ),
      ]
    : posting.employmentTypes;
  const names = [...new Set(positions.map((position) => position.name))].filter(
    (name) => name !== posting.title,
  );
  const positionNames = names.length
    ? `${names.slice(0, 3).join(" · ")}${names.length > 3 ? ` 외 ${names.length - 3}개 직무` : ""}`
    : [...new Set(positions.map((position) => position.category))].join(" · ") ||
      "모집 직무 상세에서 확인";

  return (
    <div className="relative">
      <Link
        href={`${ROUTES.jobView(posting.id)}${returnHref ? `&returnTo=${encodeURIComponent(returnHref)}` : ""}`}
        className="flex items-center gap-3 border-b border-[#eee] py-3 pr-11 md:min-h-[112px] md:gap-0 md:rounded-lg md:border md:border-[#ddd] md:bg-white md:py-3.5 md:pr-11 md:hover:border-primary"
      >
        <div className="flex shrink-0 justify-center md:w-[84px]">
          <CompanyLogo
            companyName={posting.companyName}
            logoUrl={posting.logoUrl}
            className="h-11 w-14 text-base md:h-12 md:w-[68px]"
          />
        </div>

        <div className="min-w-0 flex-1 md:pr-4">
          <p className="text-base font-semibold text-[#333] md:text-sm md:font-medium md:text-[#475467]">
            {posting.companyName}
          </p>
          <p className="mt-0.5 line-clamp-2 text-sm font-bold text-[#333] md:text-base">
            {posting.title}
          </p>
          <p className="truncate text-sm text-[#667085] md:mt-0.5">
            {matchedPositions && (
              <span className="font-medium text-primary">
                조건 일치 {matchedPositions.length}개 직무 ·{" "}
              </span>
            )}
            {positionNames}
          </p>
          <p className="flex items-center gap-1.5 text-sm text-[#667085] md:mt-1">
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

        <div className="hidden w-[128px] shrink-0 flex-col gap-1 text-sm break-keep text-[#333] md:flex">
          <span className="flex items-center gap-1.5">
            <Building2 aria-hidden className="size-4 text-[#bbb]" />
            {posting.companyType}
          </span>
          {employmentTypes.some(Boolean) && (
            <span className="flex items-center gap-1.5">
              <UserRound aria-hidden className="size-4 text-[#bbb]" />
              {employmentTypes.filter(Boolean).join(", ")}
            </span>
          )}
        </div>
        <p className="hidden w-[105px] shrink-0 pr-4 text-right text-sm text-[#555] md:block">
          {posting.isRolling ? "상시채용" : formatDeadline(posting.endAt)}
        </p>
      </Link>
      <div className="absolute top-3 right-2">
        <FavoriteButton postingId={posting.id} compact />
      </div>
    </div>
  );
}
