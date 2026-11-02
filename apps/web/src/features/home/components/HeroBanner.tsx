import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import { ROUTES } from "@/constants/routes";

export function HeroBanner() {
  return (
    <section
      className="flex flex-col justify-between gap-4 rounded-2xl border border-[#e0edf3] bg-gradient-to-br from-accent to-[#f6f9fc] px-5 py-5 md:flex-row md:items-center md:px-8 md:py-6"
      aria-labelledby="home-heading"
    >
      <div>
        <p className="text-xs font-semibold tracking-wide text-primary">지원의 시작부터, Jobis</p>
        <h1
          id="home-heading"
          className="mt-2 text-xl leading-snug font-bold tracking-tight text-navy md:text-3xl"
        >
          나에게 맞는 공고를 찾고,
          <br />
          다음 지원을 준비하세요
        </h1>
        <p className="mt-2 text-sm leading-6 text-pretty break-keep text-[#526779] md:text-base">
          채용 일정을 살펴보고 내 경험을 자기소개서로 이어가세요.
        </p>
      </div>
      <Link
        href={ROUTES.calendar}
        className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:self-center"
      >
        <CalendarDays aria-hidden className="size-5" />
        채용 달력 보기
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
