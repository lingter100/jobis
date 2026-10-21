import Link from "next/link";
import { ChevronRight, Send, Share2, Star } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting } from "@/features/job-posting/types";

/** 공고 상세 상단: 기업명 → 공고명 → 조회 지표 → 채용 사이트·공유·즐겨찾기·자동 지원 */
export function JobPostingSummary({ posting }: { posting: JobPosting }) {
  return (
    <section aria-label="공고 요약" className="pt-6 pb-8">
      <Link href={ROUTES.comingSoon} className="inline-flex items-center gap-2">
        <CompanyLogo companyName={posting.companyName} className="size-8 text-sm" />
        <span className="text-base font-semibold text-[#333]">{posting.companyName}</span>
        <ChevronRight aria-hidden className="size-4 text-[#999]" />
      </Link>

      <h1 className="mt-3 text-2xl leading-[34px] font-bold text-[#333]">{posting.title}</h1>
      <p className="mt-1 text-sm text-[#555]">
        {posting.isRolling ? (
          <>
            이 공고는 <span className="text-primary">수시채용</span> 공고입니다. 채용이 끝나면 예고
            없이 마감될 수 있습니다.
          </>
        ) : (
          <>
            이 공고는 <span className="text-primary">마감일 23:59</span>까지 접수하는 공고입니다.
            지원을 서두르세요.
          </>
        )}
      </p>
      {posting.tags && posting.tags.length > 0 && (
        <ul aria-label="공고 특징" className="mt-3 flex flex-wrap gap-1.5">
          {posting.tags.map((tag) => (
            <li key={tag} className="rounded-full bg-accent px-2.5 py-0.5 text-xs text-primary">
              {tag}
            </li>
          ))}
        </ul>
      )}

      <dl className="mt-6 grid grid-cols-3 divide-x divide-[#ddd] text-center text-xs text-[#555] md:text-sm">
        <div className="flex flex-col items-center md:flex-row md:justify-center md:gap-1">
          <dt>공고 조회</dt>
          <dd>{posting.viewCount.toLocaleString()}회</dd>
        </div>
        <div className="flex flex-col items-center md:flex-row md:justify-center md:gap-1">
          <dt>즐겨찾기</dt>
          <dd>{posting.bookmarkCount.toLocaleString()}회</dd>
        </div>
        <div className="flex flex-col items-center md:flex-row md:justify-center md:gap-1">
          <dt>홈페이지 방문</dt>
          <dd>{posting.homepageVisitCount.toLocaleString()}회</dd>
        </div>
      </dl>

      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4 md:gap-4">
        <a
          href={posting.applyUrl}
          target="_blank"
          rel="noreferrer"
          className="flex h-10 items-center justify-center rounded-md border border-[#ddd] text-sm text-[#333]"
        >
          채용 사이트
        </a>
        <button
          type="button"
          className="flex h-10 items-center justify-center gap-1 rounded-md border border-[#ddd] text-sm text-[#333]"
        >
          <Share2 aria-hidden className="size-4" />
          <span className="hidden md:inline">채용 공고</span> 공유
        </button>
        <button
          type="button"
          className="flex h-10 items-center justify-center gap-1 rounded-md border border-[#ddd] text-sm text-[#333]"
        >
          <Star aria-hidden className="size-4" />
          <span className="hidden md:inline">공고</span> 즐겨찾기
        </button>
        <Link
          href={`${ROUTES.autoApply}?jobId=${posting.id}`}
          className="flex h-10 items-center justify-center gap-1 rounded-md bg-primary text-sm font-semibold text-white"
        >
          <Send aria-hidden className="size-4" />
          자동 지원
        </Link>
      </div>
    </section>
  );
}
