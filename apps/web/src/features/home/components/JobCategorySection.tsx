"use client";

import { useState } from "react";
import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { SectionHeader } from "@/features/home/components/SectionHeader";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { formatDeadline } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 직무별 인기 공고 (직무 탭 + 4열 카드) */
export function JobCategorySection() {
  const [selected, setSelected] = useState<string>(JOB_CATEGORIES[0]);

  return (
    <section aria-label="직무별 인기 공고">
      <SectionHeader title="직무별 인기 공고" />

      <ul role="tablist" className="mt-6 flex overflow-x-auto border-b border-[#e2e2de]">
        {JOB_CATEGORIES.map((category) => (
          <li key={category} className="shrink-0">
            <button
              type="button"
              role="tab"
              aria-selected={category === selected}
              onClick={() => setSelected(category)}
              className={cn(
                "-mb-px border-b-2 border-transparent px-[17px] py-[13px] text-[15px] text-[#5c5e68]",
                category === selected && "border-primary font-semibold text-[#1c1d22]",
              )}
            >
              {category}
            </button>
          </li>
        ))}
      </ul>

      <ul className="mt-2 grid grid-cols-2 gap-6 lg:grid-cols-4">
        {MOCK_JOB_POSTINGS.map((posting) => (
          <li key={posting.id}>
            <Link
              href={ROUTES.jobView(posting.id)}
              className="relative flex h-[115px] flex-col justify-center rounded-md border border-[#ececea] bg-white px-5"
            >
              <p className="text-[15px] font-semibold text-[#1c1d22]">{posting.companyName}</p>
              <p className="text-sm text-[#5c5e68]">{posting.positions[0]?.name}</p>
              <p className="mt-1 text-xs text-[#8a8c95]">
                {formatDeadline(posting.endAt)} · {posting.writerCount.toLocaleString()}명 작성
              </p>
              <CompanyLogo
                companyName={posting.companyName}
                className="absolute right-4 bottom-4 size-8 text-sm"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
