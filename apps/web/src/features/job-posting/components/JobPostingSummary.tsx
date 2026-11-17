"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Share2 } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { StartApplicationButton } from "@/features/application-status/components/StartApplicationButton";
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
            <p className="text-sm font-semibold text-[#1c1d22]">{posting.companyName}</p>
            <p className="mt-0.5 text-xs text-[#8a8c95]">{posting.companyType}</p>
          </div>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${closed ? "bg-[#f1f1ee] text-[#8a8c95]" : "bg-[#eaf5f1] text-[#1f7a63]"}`}
        >
          {deadline}
        </span>
      </div>
      <h1 className="mt-4 text-[20px] leading-snug font-[650] tracking-[-0.01em] break-keep text-[#1c1d22]">
        {posting.title}
      </h1>
      <div className="mt-3 flex flex-wrap gap-1.5 text-xs text-[#5c5e68]">
        {posting.employmentTypes.map((type) => (
          <span key={type} className="rounded-full bg-[#f1f1ee] px-2.5 py-1">
            {type}
          </span>
        ))}
        <span className="rounded-full bg-[#f1f1ee] px-2.5 py-1">
          모집 직무 {posting.positions.length}개
        </span>
        {posting.tags?.map((tag) => (
          <span
            key={tag}
            className="rounded-full border border-[#e2e2de] px-2.5 py-1 text-[#1c1d22]"
          >
            {tag}
          </span>
        ))}
      </div>
      <div className="mt-4 flex items-start gap-2 border-y border-[#f0f0ee] py-3 text-[13px] text-[#1c1d22]">
        <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0 text-[#8a8c95]" />
        <div>
          <p className="text-xs font-medium text-[#8a8c95]">접수기간</p>
          <p className="mt-1 leading-6">
            {posting.tags?.includes("시작일 미표기")
              ? "시작일 미표기"
              : formatDateTime(posting.startAt)}{" "}
            ~ {posting.isRolling ? "채용 시 마감" : formatDateTime(posting.endAt)}
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {posting.applyUrl && (
          <a
            href={posting.applyUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] sm:flex-none"
          >
            {closed ? "원문 공고 보기" : "채용 사이트에서 지원 확인"}
            <ArrowUpRight aria-hidden className="size-4" />
          </a>
        )}
        <a
          href="#cover-letter"
          className="inline-flex h-9 flex-1 items-center justify-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] sm:flex-none"
        >
          모집 직무·문항 보기
        </a>
        {/* 선택한 직무의 양식 확인을 시작하고 지원중에서 상태를 확인한다. */}
        {!closed && (
          <StartApplicationButton
            postingId={posting.id}
            positions={posting.positions}
            className="inline-flex h-9 flex-1 items-center justify-center rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] sm:flex-none"
          />
        )}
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
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          <Share2 aria-hidden className="size-4" />
          공유
        </button>
        <FavoriteButton postingId={posting.id} className="h-9 px-3" />
      </div>
      <FavoritesNotice />
      {notice && (
        <p role="status" className="mt-3 text-xs text-[#1f7a63]">
          {notice}
        </p>
      )}
      <p className="mt-4 text-xs leading-5 text-[#8a8c95]">
        {closed ? "접수기간이 지난 공고입니다. " : ""}직무별 일정과 실제 지원 가능 여부는 채용
        사이트에서 확인해 주세요.
      </p>
      <Link
        href={ROUTES.calendar}
        className="mt-2 inline-block text-xs text-[#5c5e68] underline underline-offset-2 hover:text-[#1c1d22]"
      >
        채용달력에서 다른 일정 살펴보기
      </Link>
    </section>
  );
}
