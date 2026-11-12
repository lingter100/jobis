"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_COMPANY_APPLY_STATS } from "@/features/company/mocks/companies";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";

const PAGE_SIZE = 2;

/** 실시간 많이 지원하는 기업. 2개씩 넘겨 본다. */
export function HotApplyCompanies() {
  const [page, setPage] = useState(0);
  const totalPages = Math.ceil(MOCK_COMPANY_APPLY_STATS.length / PAGE_SIZE);
  const items = MOCK_COMPANY_APPLY_STATS.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const move = (step: number) => setPage((prev) => (prev + step + totalPages) % totalPages);

  return (
    <section aria-labelledby="hot-apply-heading" className="relative mb-10">
      <h2 id="hot-apply-heading" className="mb-3 text-[13px] font-semibold text-[#5c5e68]">
        실시간 많이 지원하는 🏃
      </h2>
      <div className="absolute top-0 right-0 flex items-center gap-0.5 text-[13px]">
        <button
          type="button"
          aria-label="이전"
          onClick={() => move(-1)}
          className="flex size-6 items-center justify-center rounded hover:bg-[#f6f6f4]"
        >
          <ChevronLeft aria-hidden className="size-4 text-[#8a8c95]" />
        </button>
        <span>
          {page + 1}
          <span className="text-[#5c5e68]">/{totalPages}</span>
        </span>
        <button
          type="button"
          aria-label="다음"
          onClick={() => move(1)}
          className="flex size-6 items-center justify-center rounded hover:bg-[#f6f6f4]"
        >
          <ChevronRight aria-hidden className="size-4 text-[#8a8c95]" />
        </button>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {items.map((stat) => (
          <li key={stat.companyId}>
            <Link
              href={ROUTES.comingSoon}
              className="flex gap-3 rounded-md border border-[#ececea] bg-white p-3.5 hover:bg-[#f6f6f4]"
            >
              <CompanyLogo companyName={stat.companyName} className="size-16 text-[15px]" />
              <div className="min-w-0 text-[13px]">
                <p className="text-sm font-semibold text-[#1c1d22]">{stat.companyName}</p>
                <p className="mb-1 truncate text-[#5c5e68]">{stat.positionName}</p>
                <StatRow label="지원자수" value={`${stat.applicantCount}명`} />
                <StatRow label="가장 많이 지원한" value={stat.topSchoolMajor} />
                <StatRow
                  label="평균"
                  value={`토익 ${stat.averageToeic}, 학점 ${stat.averageGpa}`}
                />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex gap-1">
      <span className="shrink-0 text-[#1c1d22]">{label}</span>
      <span className="truncate text-[#5c5e68]">{value}</span>
    </p>
  );
}
