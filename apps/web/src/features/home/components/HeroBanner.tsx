import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import { ROUTES } from "@/constants/routes";

export function HeroBanner() {
  return (
    <section
      className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center"
      aria-labelledby="home-heading"
    >
      <div>
        <p className="text-sm font-semibold text-[#4355e9]">지원의 시작부터, Jobis</p>
        <h1
          id="home-heading"
          className="mt-1 text-[26px] leading-tight font-extrabold tracking-tight text-[#111827] sm:text-4xl"
        >
          다음 커리어의 시작, Jobis.
        </h1>
        <p className="mt-1 text-sm leading-6 text-pretty break-keep text-[#526779] md:text-base">
          나에게 맞는 공고를 찾고, 내 경험으로 지원을 준비하세요.
        </p>
      </div>
      <Link
        href={ROUTES.calendar}
        className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-[#cdd5e5] bg-white px-4 py-2 text-sm font-semibold text-[#182033] shadow-sm hover:bg-[#f6f8ff] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:self-center"
      >
        <CalendarDays aria-hidden className="size-5" />
        채용달력 보기
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
