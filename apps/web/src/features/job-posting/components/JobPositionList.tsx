"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, PenLine } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { JobPosting } from "@/features/job-posting/types";
import { toDateKey } from "@/features/recruit-calendar/calendar";
import { cn } from "@/lib/utils";
import { FormCheckPanel } from "@/features/application-form/FormCheckPanel";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";

/** 2026-10-21 → 10.21 (직무별 마감일) */
function formatShortDate(iso: string) {
  const [, month, day] = toDateKey(iso).split("-");
  return `${month}.${day}`;
}

/** 모집 직무 목록. [자소서 문항 보기]로 문항을 펼치고, 그 문항으로 자소서 작성을 시작한다. */
export function JobPositionList({ posting }: { posting: JobPosting }) {
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <section aria-labelledby="positions-heading">
      <h2 id="positions-heading" className="sr-only">
        모집 직무
      </h2>
      <ul className="flex flex-col border-t border-[#f0f0ee]">
        {posting.positions.map((position) => {
          const isOpen = openId === position.id;
          const writeHref = `${ROUTES.coverLetterNew}?jobId=${encodeURIComponent(posting.id)}&positionId=${encodeURIComponent(position.id)}`;

          return (
            <li key={position.id} className="border-b border-[#f0f0ee]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 md:flex-nowrap">
                <span className="w-10 text-xs text-[#8a8c95]">
                  {position.employmentTypes?.length === 0 ? "" : position.employmentType}
                </span>
                <span className="flex-1 text-sm font-semibold text-[#1c1d22]">
                  {position.name}
                  {position.applicationClosed && (
                    <span className="ml-2 text-xs font-normal text-[#b0452f]">접수 마감 확인</span>
                  )}
                  {position.applicationLinkStatus === "located" && (
                    <span className="ml-2 text-xs font-normal text-[#8a8c95]">
                      원문에서 접수처 주소 확인
                    </span>
                  )}
                  {position.applicationLinkStatus === "offline" && (
                    <span className="ml-2 text-xs font-normal text-[#8a8c95]">
                      이메일·방문 접수 확인
                    </span>
                  )}
                  {["review", "blocked", "error"].includes(
                    position.applicationLinkStatus ?? "",
                  ) && (
                    <span className="ml-2 text-xs font-normal text-[#8a8c95]">
                      실제 지원처 확인 필요
                    </span>
                  )}
                  {position.endAt && position.endAt !== posting.endAt && (
                    <span className="ml-2 text-xs font-normal text-[#8a8c95] tabular-nums">
                      {position.isRolling ? "수시" : `~${formatShortDate(position.endAt)}`}
                    </span>
                  )}
                </span>
                {position.applyUrl && position.applyUrl !== posting.applyUrl && (
                  <a
                    href={position.applyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[13px] text-[#5c5e68] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
                  >
                    {position.applicationClosed ? "마감 공고 확인" : "직무 공고"}
                  </a>
                )}
                <button
                  type="button"
                  disabled={position.applicationClosed}
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : position.id)}
                  className="flex h-8 items-center gap-1 rounded-md border border-[#d8d8d4] px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  자소서 문항 보기
                  <ChevronDown aria-hidden className={cn("size-4", isOpen && "rotate-180")} />
                </button>
              </div>

              {isOpen && (
                <div className="border-t border-[#f0f0ee] bg-[#f6f6f4] px-4 py-4">
                  <FormCheckPanel
                    postingId={posting.id}
                    positionId={position.id}
                    applicationUrl={position.applyUrl || posting.applyUrl}
                    autoStart
                  />
                  <Link
                    href={`/application-forms/?postingId=${encodeURIComponent(posting.id)}&positionId=${encodeURIComponent(position.id)}`}
                    className="mb-3 inline-block text-[13px] font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
                  >
                    문항 확인·PC 진행 상태 자세히 보기
                  </Link>
                  <p className="mb-2 text-xs text-[#8a8c95]">
                    아래는 기존 공고에서 가져온 문항입니다. 실제 지원 양식 확인 결과와 구분해 확인해
                    주세요.
                  </p>
                  {position.questions.length === 0 && (
                    <p className="text-[13px] leading-6 text-[#5c5e68]">
                      공고 본문에 등록된 자소서 문항은 없습니다. 위에서 문항 가져오기를 요청하거나{" "}
                      <a
                        href={position.applyUrl || posting.applyUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-[#1c1d22] underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
                      >
                        채용 사이트
                      </a>
                      에서 직접 확인할 수 있어요.
                    </p>
                  )}
                  <ol className="flex flex-col gap-3">
                    {position.questions.map((question, index) => (
                      <li key={question.id} className="text-sm leading-6 text-[#1c1d22]">
                        <span className="font-semibold">{index + 1}. </span>
                        {question.question}
                        {question.maxLength > 0 && (
                          <span className="ml-1 text-xs text-[#8a8c95] tabular-nums">
                            ({question.maxLength.toLocaleString()}자)
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                  <Link
                    href={writeHref}
                    className="mt-4 flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d]"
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
        <InquiryDialog
          posting={{ id: posting.id, title: `${posting.companyName} ${posting.title}` }}
          trigger={
            <button
              type="button"
              className="text-xs text-[#8a8c95] underline underline-offset-2 hover:text-[#1c1d22]"
            >
              공고 오류 신고
            </button>
          }
        />
      </p>
    </section>
  );
}
