import Link from "next/link";
import { Building2, CalendarDays, UserRound } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting, JobPosition } from "@/features/job-posting/types";
import { formatDateTime, formatDeadline } from "@/lib/date";
import { cn } from "@/lib/utils";

type JobPostingListItemProps = {
  posting: JobPosting;
  returnHref?: string;
  matchedPositions?: JobPosition[];
  variant?: "search";
};

/** 공고 목록 한 줄. PC: 로고 | 공고 정보 | 기업형태·채용형태 | 남은 기간, 모바일: 로고 | 기업·직무·마감일 */
export function JobPostingListItem({
  posting,
  returnHref,
  matchedPositions,
  variant,
}: JobPostingListItemProps) {
  const isSearch = variant === "search";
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
        className={cn(
          "flex items-center gap-3 border-b border-[#eee] py-3 pr-11 md:min-h-[112px] md:gap-0 md:rounded-lg md:border md:border-[#ddd] md:bg-white md:py-3.5 md:pr-11 md:hover:border-primary",
          isSearch &&
            "rounded-xl border border-[#dce4eb] bg-white pl-3 shadow-xs transition-colors hover:border-[var(--posting-brand)] md:gap-4 md:rounded-2xl md:border-[#dce4eb] md:pr-14 md:pl-4 md:hover:border-[var(--posting-brand)]",
        )}
      >
        <div className="flex shrink-0 justify-center md:w-[84px]">
          <CompanyLogo
            companyName={posting.companyName}
            logoUrl={posting.logoUrl}
            className={cn(
              "h-11 w-14 text-base md:h-12 md:w-[68px]",
              isSearch &&
                "rounded-xl border border-[#e0e9f0] bg-[#f6f9fc] text-[var(--posting-ink)] md:h-14 md:w-[72px]",
            )}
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

        <div
          className={cn(
            "hidden w-[128px] shrink-0 flex-col gap-1 text-sm break-keep text-[#333] md:flex",
            isSearch && "border-l border-[#e4ebf0] pl-4 lg:w-40",
          )}
        >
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
        <p
          className={cn(
            "hidden w-[105px] shrink-0 pr-4 text-right text-sm text-[#555] md:block",
            isSearch && "pr-0",
          )}
        >
          <span
            className={cn(
              isSearch &&
                "inline-flex rounded-full bg-[var(--posting-tint)] px-2.5 py-1 text-xs font-semibold text-[var(--posting-ink)]",
            )}
          >
            {posting.isRolling ? "상시채용" : formatDeadline(posting.endAt)}
          </span>
        </p>
      </Link>
      <div
        className={cn(
          "absolute top-3 right-2",
          isSearch && "md:top-1/2 md:right-3 md:-translate-y-1/2",
        )}
      >
        <FavoriteButton
          postingId={posting.id}
          compact
          className={
            isSearch
              ? "border-[#e2ebf2] text-[var(--posting-ink)] hover:bg-[var(--posting-tint)]"
              : undefined
          }
        />
      </div>
    </div>
  );
}
