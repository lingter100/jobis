import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import { ROUTES } from "@/constants/routes";

export function HeroBanner() {
  return (
    <section
      className="flex flex-col justify-between gap-4 border-b border-[#ececea] pb-6 md:flex-row md:items-end"
      aria-labelledby="home-heading"
    >
      <div>
        <p className="text-xs font-medium text-[#8a8c95]">지원의 시작부터, Jobis</p>
        <h1
          id="home-heading"
          className="mt-1 text-[20px] leading-snug font-semibold tracking-[-0.01em] text-[#1c1d22]"
        >
          나에게 맞는 공고를 찾고,
          <br />
          다음 지원을 준비하세요
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#5c5e68]">
          채용 일정을 살펴보고 내 경험을 자기소개서로 이어가세요.
        </p>
      </div>
      <Link
        href={ROUTES.calendar}
        className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 self-start rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] md:self-auto"
      >
        <CalendarDays aria-hidden className="size-4" />
        채용 달력 보기
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
