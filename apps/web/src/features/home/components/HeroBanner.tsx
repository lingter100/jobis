import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import { ROUTES } from "@/constants/routes";

export function HeroBanner() {
  return (
    <section
      className="flex flex-col justify-between gap-6 rounded-2xl bg-accent px-6 py-8 md:flex-row md:items-center md:px-10 md:py-10"
      aria-labelledby="home-heading"
    >
      <div>
        <p className="text-sm font-semibold text-primary">지원의 시작부터, Jobis</p>
        <h1
          id="home-heading"
          className="mt-3 text-2xl leading-snug font-bold text-navy md:text-4xl"
        >
          나에게 맞는 공고를 찾고,
          <br />
          다음 지원을 준비하세요
        </h1>
        <p className="mt-4 text-sm leading-6 text-navy/80 md:text-base">
          채용 일정을 살펴보고 내 경험을 자기소개서로 이어가세요.
        </p>
      </div>
      <Link
        href={ROUTES.calendar}
        className="inline-flex shrink-0 items-center justify-center gap-3 self-start rounded-xl bg-primary px-6 py-4 font-semibold text-white md:self-center"
      >
        <CalendarDays aria-hidden className="size-5" />
        채용 달력 보기
        <ArrowUpRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}
