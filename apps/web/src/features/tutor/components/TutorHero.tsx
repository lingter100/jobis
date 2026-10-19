import { Check, Play, ShoppingCart, Star } from "lucide-react";

import { TutorCtaButtons } from "@/features/tutor/components/TutorCtaButtons";
import { TUTOR_HERO_CHECKS, TUTOR_HERO_LESSONS, TUTOR_STATS } from "@/features/tutor/constants";
import { cn } from "@/lib/utils";

/** 상단 소개: 문구·지표·버튼(좌) + 수업 진행 안내 카드(우) */
export function TutorHero() {
  return (
    <section className="relative overflow-hidden bg-black px-4 py-16 text-white md:py-[120px]">
      <div
        aria-hidden
        className="absolute -top-20 -right-[220px] size-[500px] rounded-full bg-[radial-gradient(circle,rgba(17,138,178,0.3)_0%,transparent_70%)]"
      />
      <button
        type="button"
        className="absolute top-6 right-4 flex items-center gap-1 text-sm text-white underline underline-offset-2 md:top-10 md:right-10"
      >
        <ShoppingCart aria-hidden className="size-5" />
        구매 내역
      </button>

      <div className="relative mx-auto flex max-w-[1136px] flex-col items-center gap-12 lg:flex-row lg:justify-center lg:gap-8">
        <div className="flex w-full max-w-[512px] flex-col gap-8">
          <div className="flex flex-col gap-5">
            <h1 className="text-[36px] leading-[1.3] font-bold md:text-[56px]">
              이 정도 준비했는데
              <br />왜 취업이 안될까?
            </h1>
            <p className="leading-normal md:text-lg">
              삼성, 현대, 롯데 상위 10% 출신 현직자가
              <br />
              직무선정부터 회사별 맞춤 전략까지 1대1로 짜드려요
            </p>
          </div>
          <dl className="flex items-center gap-4 rounded-xl border border-white/30 px-5 py-5 md:gap-6 md:px-6">
            {TUTOR_STATS.map((stat, index) => (
              <div key={stat.label} className="flex items-center gap-4 md:gap-6">
                {index > 0 && <span aria-hidden className="h-7 w-px bg-white/20" />}
                <div>
                  <dt className="mb-1 text-xs font-bold whitespace-nowrap text-white/60 md:text-sm">
                    {stat.label}
                  </dt>
                  <dd className="text-lg font-bold whitespace-nowrap tabular-nums md:text-2xl">
                    {stat.value}
                  </dd>
                </div>
              </div>
            ))}
          </dl>
          <TutorCtaButtons />
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-white/40">
            {TUTOR_HERO_CHECKS.map((check) => (
              <li key={check}>✓ {check}</li>
            ))}
          </ul>
        </div>

        <TutorLessonPreview />
      </div>
    </section>
  );
}

function TutorLessonPreview() {
  return (
    <div className="relative w-full max-w-[720px] rounded-3xl bg-navy p-5 pt-14 md:p-11">
      <div className="absolute top-4 right-4 rounded-xl bg-white/20 px-4 py-2.5 backdrop-blur md:top-10 md:right-10">
        <p className="font-bold">🎉 삼성전자 최종 합격!</p>
        <p className="text-xs text-white/80">마케팅팀 · 3개월 수업</p>
      </div>
      <dl className="mb-[-24px] flex w-fit gap-6 rounded-2xl bg-[#1d1f33] px-6 pt-4 pb-10">
        {TUTOR_STATS.filter((stat) => stat.label !== "현직자 멘토").map((stat) => (
          <div key={stat.label}>
            <dt className="text-sm text-white/60">{stat.label}</dt>
            <dd className="text-2xl font-bold md:text-[40px]">{stat.value.split(" ")[0]}</dd>
          </div>
        ))}
      </dl>
      <div className="relative ml-auto rounded-2xl bg-white p-5 text-[#222] md:w-[88%] md:p-8">
        <h2 className="mb-5 text-xl font-bold md:text-[32px]">1:1 현직자 수업 진행 안내</h2>
        <div className="mb-4 flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-full bg-navy/80 text-xl">
            💻
          </span>
          <div className="flex-1">
            <p className="text-lg font-bold">김고수 멘토</p>
            <p className="text-sm text-[#777]">영업직무 · 7년차</p>
          </div>
          <span aria-label="별점 5점" className="flex text-[#f5b301]">
            {Array.from({ length: 5 }, (_, i) => (
              <Star key={i} aria-hidden className="size-3.5 fill-current" />
            ))}
          </span>
        </div>
        <ol className="flex flex-col gap-2">
          {TUTOR_HERO_LESSONS.map((lesson) => (
            <li
              key={lesson.round}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-3 text-sm md:text-base",
                lesson.status === "current" && "bg-accent font-semibold",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full",
                  lesson.status === "done" && "bg-green-600 text-white",
                  lesson.status === "current" && "bg-primary text-white",
                  lesson.status === "todo" && "bg-[#eee]",
                )}
              >
                {lesson.status === "done" && <Check className="size-3.5" />}
                {lesson.status === "current" && <Play className="size-3 fill-current" />}
              </span>
              <span
                className={cn("flex-1", lesson.status === "done" && "text-[#999] line-through")}
              >
                {lesson.title}
              </span>
              <span
                className={cn("text-xs text-[#777]", lesson.status === "current" && "text-primary")}
              >
                {lesson.round}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
