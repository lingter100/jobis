"use client";

import { useRef } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { ROUTES } from "@/constants/routes";
import { JobPositionList } from "@/features/job-posting/components/JobPositionList";
import {
  CompanyInfoContent,
  JobDescriptionContent,
} from "@/features/job-posting/components/JobPostingInfo";
import { JobPostingSummary } from "@/features/job-posting/components/JobPostingSummary";
import type { JobPosting } from "@/features/job-posting/types";
import { cn } from "@/lib/utils";

const TABS = [
  { id: "cover-letter", label: "자기소개서" },
  { id: "description", label: "상세 요강" },
  { id: "company", label: "기업 정보" },
] as const;

type JobPostingDialogProps = {
  posting: JobPosting | undefined;
  prev: JobPosting | undefined;
  next: JobPosting | undefined;
  onNavigate: (postingId: string) => void;
  onClose: () => void;
};

/**
 * 채용달력(PC)에서 공고를 누르면 여는 공고 창.
 * 왼쪽 탭 · 가운데 공고 내용 · 오른쪽 기업 회원 영역, 화면 양끝에 이전·다음 공고 이동.
 */
export function JobPostingDialog({
  posting,
  prev,
  next,
  onNavigate,
  onClose,
}: JobPostingDialogProps) {
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  return (
    <DialogPrimitive.Root open={Boolean(posting)} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 overflow-y-auto outline-none"
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          {posting && (
            <>
              <div className="mx-auto flex w-fit items-start gap-0 py-[60px]">
                <nav
                  aria-label="공고 메뉴"
                  className="sticky top-[70px] mt-[70px] flex w-[140px] flex-col gap-3"
                >
                  {TABS.map((tab, index) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() =>
                        sectionRefs.current[tab.id]?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        })
                      }
                      className={cn(
                        "h-[54px] rounded-l-md text-[17px] shadow-sm",
                        index === 0
                          ? "bg-primary font-semibold text-white"
                          : "bg-white text-[#333]",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </nav>

                <div className="relative w-[min(1040px,calc(100vw-480px))] rounded-lg bg-white px-12 pb-12">
                  <DialogPrimitive.Close
                    aria-label="닫기"
                    className="absolute top-8 right-8 text-[#777] hover:text-[#333]"
                  >
                    <X aria-hidden className="size-7" />
                  </DialogPrimitive.Close>
                  <DialogPrimitive.Title className="sr-only">
                    {posting.companyName} {posting.title}
                  </DialogPrimitive.Title>

                  <div className="pt-10">
                    <JobPostingSummary posting={posting} />
                  </div>
                  <section
                    ref={(element) => {
                      sectionRefs.current["cover-letter"] = element;
                    }}
                    className="scroll-mt-6"
                  >
                    <JobPositionList posting={posting} />
                  </section>
                  <section
                    ref={(element) => {
                      sectionRefs.current.description = element;
                    }}
                    className="mt-10 scroll-mt-6"
                  >
                    <JobDescriptionContent posting={posting} />
                  </section>
                  <section
                    ref={(element) => {
                      sectionRefs.current.company = element;
                    }}
                    className="mt-10 scroll-mt-6"
                  >
                    <CompanyInfoContent posting={posting} />
                  </section>
                </div>

                <aside className="sticky top-[60px] ml-6 flex w-[220px] flex-col gap-3">
                  <Link
                    href={ROUTES.comingSoon}
                    className="flex h-12 items-center justify-center rounded-md border border-primary/30 bg-accent text-[15px] text-primary"
                  >
                    기업 회원 공고 신청
                  </Link>
                  {/* 광고 자리 */}
                  <div
                    aria-hidden
                    className="flex h-[480px] items-center justify-center rounded-md bg-white/80 text-sm text-[#bbb]"
                  >
                    광고
                  </div>
                </aside>
              </div>

              <NavArrow side="left" posting={prev} onNavigate={onNavigate} />
              <NavArrow side="right" posting={next} onNavigate={onNavigate} />
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

function NavArrow({
  side,
  posting,
  onNavigate,
}: {
  side: "left" | "right";
  posting: JobPosting | undefined;
  onNavigate: (postingId: string) => void;
}) {
  if (!posting) return null;
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={() => onNavigate(posting.id)}
      aria-label={`${side === "left" ? "이전" : "다음"} 공고: ${posting.companyName}`}
      className={cn(
        "fixed top-1/2 flex w-[110px] -translate-y-1/2 flex-col items-center gap-2 text-white",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <Icon aria-hidden className="size-14" strokeWidth={1.5} />
      <span className="truncate text-sm">{posting.companyName}</span>
    </button>
  );
}
