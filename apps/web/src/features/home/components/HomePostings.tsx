"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useJobPostings } from "@/features/job-posting/api";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import type { JobPosting } from "@/features/job-posting/types";
import { homePostings } from "../postings";
import { formatDday, formatDateTime } from "@/lib/date";

function PostingCards({ items, now }: { items: JobPosting[]; now: number }) {
  if (!items.length)
    return (
      <p className="border-y border-[#f0f0ee] py-10 text-center text-[13px] text-[#8a8c95]">
        조건에 맞는 공고가 없습니다.
      </p>
    );
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((posting) => (
        <li key={posting.id}>
          <Link
            href={ROUTES.jobView(posting.id)}
            className="flex h-full flex-col rounded-md border border-[#ececea] bg-white p-4 hover:border-[#c9c9c4] focus-visible:outline-2 focus-visible:outline-primary"
          >
            <div className="flex items-center justify-between gap-3">
              <CompanyLogo
                companyName={posting.companyName}
                logoUrl={posting.logoUrl}
                className="h-10 w-20"
              />
              <span className="shrink-0 rounded-full bg-[#f1f1ee] px-2.5 py-0.5 text-xs font-semibold text-[#5c5e68]">
                {Date.parse(posting.startAt) > now
                  ? "접수 예정"
                  : posting.isRolling
                    ? "상시채용"
                    : formatDday(posting.endAt, new Date(now))}
              </span>
            </div>
            <p className="mt-3 text-[13px] text-[#5c5e68]">{posting.companyName}</p>
            <h3 className="mt-1 line-clamp-2 min-h-12 text-sm leading-6 font-semibold text-[#1c1d22]">
              {posting.title}
            </h3>
            {posting.employmentTypes.length > 0 && (
              <p className="mt-2 text-xs text-[#8a8c95]">{posting.employmentTypes.join(" · ")}</p>
            )}
            <p className="mt-auto pt-3 text-xs text-[#8a8c95] tabular-nums">
              {posting.isRolling ? "채용 시 마감" : `${formatDateTime(posting.endAt)} 마감`}
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Heading({ title, href }: { title: string; href: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[15px] font-semibold text-[#1c1d22]">{title}</h2>
      <Link
        href={href}
        className="flex shrink-0 items-center gap-1 text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
      >
        전체 보기
        <ArrowRight aria-hidden className="size-3.5" />
      </Link>
    </div>
  );
}

export function HomePostings() {
  const state = useJobPostings();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const [category, setCategory] = useState("");
  if (state.status === "loading")
    return (
      <section aria-label="채용공고 불러오기" aria-busy="true">
        <p role="status" className="py-6 text-[13px] text-[#8a8c95]">
          실제 채용공고를 불러오고 있습니다.
        </p>
        <div aria-hidden className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-52 animate-pulse rounded-md bg-[#f6f6f4]" />
          ))}
        </div>
      </section>
    );
  if (state.status === "error")
    return (
      <section role="alert" className="border-y border-[#f0f0ee] py-10 text-center">
        <h2 className="text-[15px] font-semibold">공고를 불러오지 못했습니다</h2>
        <p className="mt-2 text-[13px] text-[#5c5e68]">{state.message}</p>
        <Link
          href={ROUTES.jobs}
          className="mt-3 inline-block text-[13px] font-semibold text-[#0e7596] hover:underline"
        >
          채용공고 목록에서 다시 확인하기 →
        </Link>
      </section>
    );
  const { available, latest, closing } = homePostings(state.data.items, now);
  const categoryItems = available
    .filter(
      (posting) =>
        !category || posting.positions.some((position) => position.category === category),
    )
    .sort((a, b) => Date.parse(b.startAt) - Date.parse(a.startAt))
    .slice(0, 8);
  return (
    <div className="flex flex-col gap-10">
      <section aria-label="최근 채용공고" className="space-y-3">
        <Heading title="최근 채용공고" href={`${ROUTES.jobs}/?sort=latest`} />
        <PostingCards items={latest} now={now} />
      </section>
      <section aria-label="마감이 가까운 채용공고" className="space-y-3">
        <Heading title="마감이 가까운 채용공고" href={`${ROUTES.jobs}/?sort=deadline`} />
        <PostingCards items={closing} now={now} />
      </section>
      <section aria-label="직무별 채용공고" className="space-y-3">
        <Heading
          title="직무별 채용공고"
          href={`${ROUTES.jobs}/${category ? `?category=${encodeURIComponent(category)}` : ""}`}
        />
        <div className="flex flex-wrap gap-1.5" aria-label="직무 선택">
          {["", ...JOB_CATEGORIES].map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
              className={`rounded-full border px-3 py-1 text-[13px] ${category === item ? "border-[#1c1d22] bg-[#1c1d22] font-semibold text-white" : "border-[#e2e2de] text-[#5c5e68] hover:border-[#c9c9c4] hover:bg-[#f6f6f4]"}`}
            >
              {item || "전체"}
            </button>
          ))}
        </div>
        <PostingCards items={categoryItems} now={now} />
      </section>
    </div>
  );
}
