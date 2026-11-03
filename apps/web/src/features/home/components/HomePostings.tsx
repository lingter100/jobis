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
      <p className="rounded-xl bg-ivory px-6 py-10 text-center text-sm text-[#777]">
        조건에 맞는 공고가 없습니다.
      </p>
    );
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-4">
      {items.map((posting) => (
        <li key={posting.id}>
          <Link
            href={ROUTES.jobView(posting.id)}
            className="group flex h-full flex-col rounded-2xl border border-[#e1e7ed] bg-white p-5 transition-colors hover:border-primary/60 hover:bg-[#fbfdff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <div className="flex items-center justify-between gap-3">
              <CompanyLogo
                companyName={posting.companyName}
                logoUrl={posting.logoUrl}
                className="h-11 w-20"
              />
              <span className="shrink-0 rounded-full bg-accent px-2.5 py-1 text-xs font-semibold text-primary">
                {Date.parse(posting.startAt) > now
                  ? "접수 예정"
                  : posting.isRolling
                    ? "상시채용"
                    : formatDday(posting.endAt, new Date(now))}
              </span>
            </div>
            <p className="mt-4 truncate text-sm font-medium text-[#526273]">
              {posting.companyName}
            </p>
            <h3 className="mt-1.5 line-clamp-2 min-h-12 text-base leading-6 font-semibold tracking-tight text-[#243746] group-hover:text-primary">
              {posting.title}
            </h3>
            <p className="mt-3 min-h-10 text-xs leading-5 text-[#667085]">
              {posting.employmentTypes.join(" · ")}
            </p>
            <p className="mt-auto border-t border-[#edf1f5] pt-3 text-xs leading-5 text-[#667085]">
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
    <div className="flex items-center justify-between gap-3 border-b border-[#e7edf3] pb-3">
      <h2 className="text-xl font-bold tracking-tight text-[#243746] md:text-2xl">{title}</h2>
      <Link
        href={href}
        className="flex min-h-10 shrink-0 items-center gap-1 rounded-lg px-2 text-sm font-medium text-primary hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
      >
        전체 보기
        <ArrowRight aria-hidden className="size-4" />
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
        <p role="status" className="py-6 text-sm text-[#777]">
          실제 채용공고를 불러오고 있습니다.
        </p>
        <div aria-hidden className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="h-52 animate-pulse rounded-xl bg-ivory" />
          ))}
        </div>
      </section>
    );
  if (state.status === "error")
    return (
      <section role="alert" className="rounded-xl border border-[#ddd] p-6">
        <h2 className="font-semibold">공고를 불러오지 못했습니다</h2>
        <p className="mt-2 text-sm text-[#777]">{state.message}</p>
        <Link href={ROUTES.jobs} className="mt-4 inline-block text-sm font-semibold text-primary">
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
    <div className="flex flex-col gap-10 md:gap-12">
      <section aria-label="최근 채용공고" className="space-y-4">
        <Heading title="최근 채용공고" href={ROUTES.jobs} />
        <PostingCards items={latest} now={now} />
      </section>
      <section aria-label="마감이 가까운 채용공고" className="space-y-4">
        <Heading title="마감이 가까운 채용공고" href={`${ROUTES.jobs}/?sort=deadline`} />
        <PostingCards items={closing} now={now} />
      </section>
      <section aria-label="직무별 채용공고" className="space-y-4">
        <Heading
          title="직무별 채용공고"
          href={`${ROUTES.jobs}/${category ? `?category=${encodeURIComponent(category)}` : ""}`}
        />
        <div className="flex flex-wrap gap-2" aria-label="직무 선택">
          {["", ...JOB_CATEGORIES].map((item) => (
            <button
              type="button"
              key={item}
              aria-pressed={category === item}
              onClick={() => setCategory(item)}
              className={`rounded-full border px-3 py-2 text-sm ${category === item ? "border-primary bg-primary text-white" : "border-[#dfe6ed] bg-white text-[#526273] hover:border-primary hover:bg-accent"}`}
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
