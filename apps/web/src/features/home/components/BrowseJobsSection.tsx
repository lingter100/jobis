"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { cn } from "@/lib/utils";

/** 공고 유형 × 직무 바로가기. 필터 연동 전까지 모두 공고 목록으로 연결한다. */
const BROWSE_GROUPS = [
  {
    title: "대기업 채용공고 🚀",
    links: JOB_CATEGORIES.map((category) => `대기업 ${category} 채용`),
  },
  {
    title: "신입 채용공고 🐥",
    links: ["대기업 신입 채용", ...JOB_CATEGORIES.map((category) => `신입 ${category} 채용`)],
  },
  {
    title: "인턴 채용공고 🌱",
    links: ["대기업 인턴 채용", ...JOB_CATEGORIES.map((category) => `인턴 ${category} 채용`)],
  },
  {
    title: "경력 채용공고 🐓",
    links: ["대기업 경력 채용", ...JOB_CATEGORIES.map((category) => `경력 ${category} 채용`)],
  },
];

export function BrowseJobsSection() {
  const [expanded, setExpanded] = useState(true);

  return (
    <section aria-labelledby="browse-heading" className="bg-ivory/60 pt-[72px] pb-12">
      <Container className="flex flex-col items-center">
        <h2 id="browse-heading" className="text-[32px] leading-[44px] font-bold text-[#333]">
          어떤 공고를 찾고 있나요? 👀
        </h2>
        <p className="mt-2 text-lg text-[#555]">
          나에게 맞는 공고를 못찾겠다면? 인기 있는 테마 공고부터 탐색해 보세요
        </p>

        <div
          className={cn(
            "relative mt-12 w-full overflow-hidden rounded-xl bg-white px-6 py-10 lg:px-[120px]",
            !expanded && "max-h-[220px]",
          )}
        >
          <div className="grid grid-cols-2 gap-10 lg:grid-cols-4">
            {BROWSE_GROUPS.map((group) => (
              <div key={group.title}>
                <h3 className="text-lg font-semibold text-[#333]">{group.title}</h3>
                <ul className="mt-4 flex flex-col gap-2">
                  {group.links.map((label) => (
                    <li key={label}>
                      <Link href={ROUTES.jobs} className="text-sm text-[#555] hover:text-primary">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {!expanded && (
            <div
              aria-hidden
              className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-white"
            />
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-6 flex items-center gap-1 text-[15px] text-[#555]"
        >
          {expanded ? "접어두기" : "펼쳐보기"}
          <ChevronDown aria-hidden className={cn("size-4", expanded && "rotate-180")} />
        </button>
      </Container>
    </section>
  );
}
