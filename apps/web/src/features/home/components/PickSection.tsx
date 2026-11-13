import Link from "next/link";
import { ChevronLeft, ChevronRight, Quote } from "lucide-react";

import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import { MOCK_PICK_COMPANIES } from "@/features/home/mocks/home";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { cn } from "@/lib/utils";

/** 추천 우수 채용 기업 (Jobis Pick) */
export function PickSection() {
  return (
    <section
      aria-labelledby="pick-heading"
      className="bg-gradient-to-b from-white via-accent/60 to-white py-20"
    >
      <Container className="flex flex-col items-center text-center">
        <span className="rounded-full border border-[#ececea] bg-white px-3 py-0.5 text-xs font-semibold text-primary">
          Jobis Pick
        </span>
        <h2 id="pick-heading" className="mt-3 text-[15px] font-semibold text-[#1c1d22]">
          2026 인재채용에 <span className="text-primary">진심</span>인 기업
        </h2>
        <p className="mt-2 text-sm text-[#5c5e68]">
          다년간의 데이터와 소통을 바탕으로, 잡이스가 추천하는 우수 채용 기업입니다.
        </p>

        <div className="relative mt-10 w-full">
          <ul className="grid grid-cols-3 items-center gap-6 px-10">
            {MOCK_PICK_COMPANIES.map((company, index) => (
              <li
                key={company.id}
                className={cn(
                  "rounded-md border border-[#ececea] bg-white p-5 text-left",
                  index === 1 && "py-8",
                )}
              >
                <div className="flex items-center gap-3">
                  <CompanyLogo companyName={company.companyName} className="size-12 text-[15px]" />
                  <div>
                    <p className="flex items-center text-[15px] font-semibold text-[#1c1d22]">
                      {company.companyName}
                      <ChevronRight aria-hidden className="size-4" />
                    </p>
                    <p className="text-xs text-[#8a8c95]">
                      {company.companyType} | {company.industry}
                    </p>
                  </div>
                </div>
                <p className="mt-4 text-sm text-[#5c5e68]">우리와 함께 일해요!</p>
                <div className="mt-2 rounded-md bg-accent p-4">
                  <Quote aria-hidden className="size-5 text-mint" />
                  <p className="mt-2 text-center text-sm leading-6 text-[#5c5e68]">
                    {company.message}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <CarouselArrow side="left" />
          <CarouselArrow side="right" />
        </div>

        <Link
          href={ROUTES.jobs}
          className="mt-10 flex h-9 w-full max-w-[400px] items-center justify-center rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d]"
        >
          우수 기업 채용 보러가기 →
        </Link>

        {/* 참여 기업 로고 띠 */}
        <ul className="mt-10 flex w-full justify-between">
          {MOCK_PICK_COMPANIES.map((company) => (
            <li key={company.id} className="text-sm font-semibold text-[#8a8c95]">
              {company.companyName}
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}

function CarouselArrow({ side }: { side: "left" | "right" }) {
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={side === "left" ? "이전 기업" : "다음 기업"}
      className={cn(
        "absolute top-1/2 flex size-10 -translate-y-1/2 items-center justify-center rounded-full border bg-white",
        side === "left" ? "left-0" : "right-0",
      )}
    >
      <Icon aria-hidden className="size-5 text-[#5c5e68]" />
    </button>
  );
}
