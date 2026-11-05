"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Share2 } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime, formatDeadline } from "@/lib/date";

/** 실제 공고 정보와 원문 이동을 먼저 제공한다. 미연결 지표는 표시하지 않는다. */
export function JobPostingSummary({ posting }: { posting: JobPosting }) {
  const [notice, setNotice] = useState("");
  const deadline = posting.isRolling ? "채용 시 마감" : formatDeadline(posting.endAt);
  const closed = deadline === "마감";
  return (
    <section aria-label="공고 요약" className="pt-3 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CompanyLogo
            companyName={posting.companyName}
            logoUrl={posting.logoUrl}
            className="size-12 text-sm"
          />
          <div>
            <p className="text-base font-semibold text-[#344054]">{posting.companyName}</p>
            <p className="mt-1 text-xs text-[#82909f]">{posting.companyType}</p>
          </div>
        </div>
        <span
          className={`rounded-full px-3 py-1.5 text-xs font-semibold ${closed ? "bg-[#f0f2f5] text-[#82909f]" : "bg-accent text-primary"}`}
        >
          {deadline}
        </span>
      </div>
      <h1 className="mt-5 text-2xl leading-snug font-bold break-keep text-[#283746] md:text-[28px]">
        {posting.title}
      </h1>
      <div className="mt-4 flex flex-wrap gap-2 text-xs text-[#667085]">
        {posting.employmentTypes.map((type) => (
          <span key={type} className="rounded-md bg-[#f3f5f8] px-2.5 py-1.5">
            {type}
          </span>
        ))}
        <span className="rounded-md bg-[#f3f5f8] px-2.5 py-1.5">
          모집 직무 {posting.positions.length}개
        </span>
        {posting.tags?.map((tag) => (
          <span key={tag} className="rounded-md bg-accent px-2.5 py-1.5 text-primary">
            {tag}
          </span>
        ))}
      </div>
      <div className="mt-5 flex items-start gap-2 border-y border-[#e1e7ed] py-3 text-sm text-[#475467]">
        <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 text-[#82909f]" />
        <div>
          <p className="text-xs font-semibold text-[#728093]">접수기간</p>
          <p className="mt-1 leading-6">
            {posting.tags?.includes("시작일 미표기")
              ? "시작일 미표기"
              : formatDateTime(posting.startAt)}{" "}
            ~ {posting.isRolling ? "채용 시 마감" : formatDateTime(posting.endAt)}
          </p>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        {posting.applyUrl && (
          <a
            href={posting.applyUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-white sm:flex-none"
          >
            {closed ? "원문 공고 보기" : "채용 사이트에서 지원 확인"}
            <ArrowUpRight aria-hidden className="size-4" />
          </a>
        )}
        <a
          href="#cover-letter"
          className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg border border-[#d8e0e8] px-4 text-sm font-semibold text-[#475467] sm:flex-none"
        >
          모집 직무·문항 보기
        </a>
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(window.location.href);
              setNotice("공고 링크를 복사했어요.");
            } catch {
              setNotice("주소창의 링크를 복사해 공유해 주세요.");
            }
          }}
          className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-[#d8e0e8] px-4 text-sm text-[#667085]"
        >
          <Share2 aria-hidden className="size-4" />
          공유
        </button>
        <FavoriteButton postingId={posting.id} className="min-h-11" />
      </div>
      <FavoritesNotice />
      {notice && (
        <p role="status" className="mt-3 text-xs text-primary">
          {notice}
        </p>
      )}
      <p className="mt-4 text-xs leading-5 text-[#82909f]">
        {closed ? "접수기간이 지난 공고입니다. " : ""}직무별 일정과 실제 지원 가능 여부는 채용
        사이트에서 확인해 주세요.
      </p>
      <Link
        href={ROUTES.calendar}
        className="mt-2 inline-block text-xs text-primary underline underline-offset-2"
      >
        채용달력에서 다른 일정 살펴보기
      </Link>
    </section>
  );
}
