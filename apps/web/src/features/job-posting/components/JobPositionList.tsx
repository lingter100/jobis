"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, PenLine } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";

/** 모집 직무 목록. [자소서 문항 보기]로 문항을 펼치고, 그 문항으로 자소서 작성을 시작한다. */
export function JobPositionList({ posting }: { posting: JobPosting }) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section aria-labelledby="positions-heading">
      <h2 id="positions-heading" className="sr-only">
        모집 직무
      </h2>
      <ul className="flex flex-col gap-2">
        {posting.positions.map((position) => {
          const isOpen = openId === position.id;
          const writeHref = `${ROUTES.coverLetterNew}?jobId=${posting.id}&positionId=${position.id}`;

          return (
            <li key={position.id} className="rounded-lg border border-[#ddd]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:flex-nowrap">
                <span className="w-10 text-xs text-[#999]">{position.employmentType}</span>
                <span className="flex-1 text-[15px] text-[#333]">{position.name}</span>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : position.id)}
                  className="flex h-9 items-center gap-1 rounded-md border border-primary/30 bg-accent px-3 text-sm text-primary"
                >
                  자소서 문항 보기
                  <ChevronDown aria-hidden className={cn("size-4", isOpen && "rotate-180")} />
                </button>
              </div>

              {isOpen && (
                <div className="border-t border-[#eee] bg-ivory/50 px-4 py-4">
                  <ol className="flex flex-col gap-3">
                    {position.questions.map((question, index) => (
                      <li key={question.id} className="text-sm leading-6 text-[#333]">
                        <span className="font-semibold">{index + 1}. </span>
                        {question.question}
                        <span className="ml-1 text-xs text-[#999]">
                          ({question.maxLength.toLocaleString()}자)
                        </span>
                      </li>
                    ))}
                  </ol>
                  <Link
                    href={writeHref}
                    className="mt-4 flex h-11 items-center justify-center gap-1.5 rounded-md bg-primary text-sm font-semibold text-white"
                  >
                    <PenLine aria-hidden className="size-4" />이 문항으로 자소서 쓰기
                  </Link>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-right">
        <Link href={ROUTES.comingSoon} className="text-xs text-[#999] underline underline-offset-2">
          공고 오류 신고
        </Link>
      </p>
    </section>
  );
}
