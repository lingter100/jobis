import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import {
  PASS_CASE_COMPANIES,
  PASS_COACH_GROUPS,
  PASS_COACH_REVIEWS,
  PASS_COACH_SATISFACTIONS,
  type PassCoach,
} from "@/features/pass-coach/constants";

/** 코치 목록 화면이 생기기 전까지 연결 대상 */
const COACH_LIST_HREF = ROUTES.comingSoon;

/** 상단: 합격 사례 기업 원형 로고 띠 */
export function PassCaseMarquee() {
  return (
    <section className="w-full bg-gradient-to-b from-[#07243e] to-[#295178] pt-8 pb-12 md:pt-16 md:pb-20">
      <p className="mb-4 px-4 text-[#999] md:mb-9 md:px-20 md:text-lg">합격 사례를 확인해보세요</p>
      <div className="group flex flex-col gap-2 overflow-hidden md:gap-6">
        {PASS_CASE_COMPANIES.map((row, rowIndex) => (
          <ul
            key={rowIndex}
            className="flex w-max animate-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none"
            style={{ animationDirection: rowIndex % 2 ? "reverse" : "normal" }}
          >
            {[...row, ...row, ...row, ...row].map((company, index) => (
              <li key={`${company}-${index}`} aria-hidden={index >= row.length} className="px-1">
                <span className="flex size-20 items-center justify-center rounded-full bg-white px-2 text-center text-[11px] leading-tight font-bold break-all text-navy shadow-sm md:size-[104px] md:text-[13px]">
                  {company}
                </span>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}

/** 소개 문구 + 만족 포인트 */
export function PassCoachIntro() {
  return (
    <section className="mx-auto w-full max-w-[1280px] px-4 pt-6 md:px-8 md:pt-14 lg:px-20">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-2">
        <h1 className="flex-1 text-xl font-bold text-[#333] md:text-[40px] md:leading-tight">
          합격을 위한 최상위 1% 컨설팅, 합격코치
        </h1>
        <Button asChild className="h-12 px-6 text-base font-bold">
          <Link href={COACH_LIST_HREF}>1% 전문가 확인해 보기</Link>
        </Button>
      </div>
      <p className="mt-4 text-[#555] md:text-xl">
        취업 컨설팅 고르는 데 시간 낭비하지 마세요.
        <br />
        업계 최상위 1% 전문가가 합격을 이끌어 드려요.
      </p>

      <h2 className="mt-12 text-lg font-bold text-[#333] md:mt-24 md:text-[32px]">
        합격코치를 쓰고 많은 분들이 만족했어요
      </h2>
      <p className="mt-2 mb-6 text-[#555] md:mb-10 md:text-lg">
        합격을 위한 모든 취업 준비 과정에서 도움이 될게요
      </p>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PASS_COACH_SATISFACTIONS.map((item) => (
          <li
            key={item.title}
            className="flex min-h-[160px] flex-col justify-between rounded-xl bg-accent p-6 md:min-h-[220px] md:p-8"
          >
            <p className="text-xl leading-snug font-bold whitespace-pre-line text-navy md:text-[28px]">
              {item.title}
            </p>
            <p className="text-sm text-[#555] md:text-base">{item.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** 이용 후기 띠 */
export function PassCoachReviews() {
  return (
    <section className="w-full bg-gradient-to-b from-white to-[#f3f4f6] pt-16 pb-12">
      <h2 className="mx-auto max-w-[1120px] px-4 text-base font-bold text-[#333] md:text-2xl">
        더 많은 이용 후기 확인해 보세요
      </h2>
      <div className="group mt-6 overflow-hidden md:mt-9">
        <ul className="flex w-max animate-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none">
          {[...PASS_COACH_REVIEWS, ...PASS_COACH_REVIEWS].map((review, index) => (
            <li
              key={`${review.nickname}-${index}`}
              aria-hidden={index >= PASS_COACH_REVIEWS.length}
              className="mx-2 w-[320px] rounded-xl bg-white px-6 pt-5 pb-4 md:w-[552px]"
            >
              <p className="mb-2 flex items-center gap-3 text-sm font-semibold">
                <span className="text-[#333]">{review.nickname}</span>
                <span className="text-[#ccc]">|</span>
                <span className="truncate text-navy">
                  {review.target} <span className="text-[#555]">지원</span>
                </span>
              </p>
              <p className="mb-4 line-clamp-2 h-[42px] text-sm text-[#555]">{review.content}</p>
              <p className="flex items-center justify-between gap-1.5 rounded-full bg-accent px-4 py-2 text-sm text-[#555]">
                <span className="truncate">{review.product}</span>
                <ChevronRight aria-hidden className="size-4 shrink-0" />
              </p>
            </li>
          ))}
        </ul>
      </div>
      <div className="mx-auto mt-10 max-w-[1280px] px-4 lg:px-20">
        <Button
          asChild
          variant="outline"
          className="h-12 w-full border-primary/40 text-base font-bold text-primary"
        >
          <Link href={COACH_LIST_HREF}>합격코치에서 도움받기</Link>
        </Button>
      </div>
    </section>
  );
}

/** 상황별 추천 코치 묶음 */
export function PassCoachGroups() {
  return (
    <section className="mx-auto w-full max-w-[1280px] pt-12 pb-20 md:px-20 md:pt-16 md:pb-30">
      <h2 className="mx-4 mb-1 text-lg font-bold text-[#333] md:mx-0 md:mb-2 md:text-[32px]">
        나에게 알맞은 코치로 선별했어요
      </h2>
      <p className="mx-4 mb-6 text-sm text-[#555] md:mx-0 md:mb-10 md:text-lg">
        작업 마감되기 전에 빠르게 상담받아보세요
      </p>
      {PASS_COACH_GROUPS.map((group) => (
        <div key={group.title} className="mb-6 md:mb-10">
          <h3 className="mb-2 px-4 font-bold text-[#333] md:mb-4 md:px-0 md:text-lg">
            {group.highlight && <span className="text-primary">{group.highlight} </span>}
            {group.title}
          </h3>
          <ul className="flex [scrollbar-width:none] gap-3 overflow-x-auto px-4 md:flex-wrap md:overflow-visible md:px-0">
            {group.coaches.map((coach) => (
              <li key={coach.name} className="w-[288px] shrink-0 md:w-[365px]">
                <CoachCard coach={coach} />
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="mt-10 px-4 md:px-0">
        <Button
          asChild
          variant="outline"
          className="h-12 w-full border-primary/40 text-base font-bold text-primary"
        >
          <Link href={COACH_LIST_HREF}>더 알맞은 코치 찾아보기</Link>
        </Button>
      </div>
    </section>
  );
}

function CoachCard({ coach }: { coach: PassCoach }) {
  return (
    <div className="overflow-hidden rounded-lg border border-primary/30 bg-white shadow-sm hover:border-primary/60 hover:shadow-md">
      <div className="flex gap-3 px-5 py-4">
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div>
            <p className="font-bold text-[#333]">{coach.name}</p>
            <p className="truncate text-sm text-[#555]">{coach.intro}</p>
          </div>
          <div className="flex items-center gap-1.5 text-sm">
            <span className="shrink-0 rounded border border-primary/40 bg-accent px-2 leading-6 whitespace-nowrap text-primary">
              {coach.badge}
            </span>
            <span className="text-[#ccc]">|</span>
            <span className="shrink-0 text-xs text-[#555]">합격</span>
            <span className="flex shrink-0">
              {coach.passedCompanies.map((company) => (
                <CompanyLogo
                  key={company}
                  companyName={company}
                  className="-ml-1 h-5 w-6 rounded-lg border border-[#ddd] bg-white text-[10px] first:ml-0"
                />
              ))}
            </span>
          </div>
        </div>
        <span
          aria-hidden
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-ivory text-lg font-bold text-navy md:size-20 md:text-2xl"
        >
          {coach.name.charAt(0)}
        </span>
      </div>
      {coach.comment && (
        <div className="border-t border-[#eee] bg-[#fafafa] px-5 py-3 text-sm text-[#555]">
          <p className="mb-1 font-bold text-navy">잡이스 코멘트</p>
          {coach.comment.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/** 하단 마무리 배너 */
export function PassCoachClosing() {
  return (
    <section className="flex w-full justify-center bg-[#333]">
      <div className="flex w-full max-w-[1280px] flex-col gap-6 px-4 py-8 md:flex-row md:items-center md:justify-between md:px-20 md:py-20">
        <div className="text-white">
          <p className="mb-3 text-sm md:text-base">업계 최상위 1% 전문가와 함께 합격 자신감 UP!</p>
          <p className="text-xl font-bold md:text-[32px] md:leading-snug">
            최후 합격을 위한 나만의 필살기,
            <br />
            합격 코치에서 찾아보세요
          </p>
        </div>
        <Button asChild className="h-12 px-6 text-base font-bold">
          <Link href={COACH_LIST_HREF}>합격코치 컨설팅 찾아보기</Link>
        </Button>
      </div>
    </section>
  );
}
