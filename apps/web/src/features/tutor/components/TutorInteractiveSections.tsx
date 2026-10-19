"use client";

import { useState } from "react";
import { Play } from "lucide-react";

import { TutorCtaButtons } from "@/features/tutor/components/TutorCtaButtons";
import {
  TUTOR_CURRICULUMS,
  TUTOR_INDUSTRY_FILTERS,
  TUTOR_JOB_FILTERS,
  TUTOR_MENTORS,
  TUTOR_VIDEO_CATEGORIES,
  TUTOR_VIDEO_REVIEWS,
} from "@/features/tutor/constants";
import { cn } from "@/lib/utils";

const ALL = "전체";

/** 후기 영상: 분류 칩 + 영상 카드 (영상 연동 전에는 자리만 둔다) */
export function TutorVideoReviews() {
  const [category, setCategory] = useState(ALL);
  const videos = TUTOR_VIDEO_REVIEWS.filter(
    (video) => category === ALL || video.category === category,
  );

  return (
    <section className="flex flex-col items-center bg-black px-4 py-16 text-white md:py-24">
      <h2 className="mb-6 text-center text-[28px] leading-[1.4] font-bold md:text-[40px]">
        무엇 때문에 이렇게 만족도가 높은 걸까요?
        <br />
        <span className="bg-gradient-to-r from-mint to-primary bg-clip-text font-black text-transparent">
          생생한 후기 영상
        </span>
        <span className="hidden md:inline">을 확인하세요</span>
      </h2>
      <div className="mb-8 grid w-full max-w-[576px] grid-cols-3 gap-2 md:flex md:justify-center">
        {TUTOR_VIDEO_CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={category === item}
            onClick={() => setCategory(item)}
            className={cn(
              "h-9 rounded-full px-3 text-sm whitespace-nowrap",
              category === item
                ? "bg-primary font-bold text-white"
                : "border border-[#888] hover:border-white",
            )}
          >
            {item}
          </button>
        ))}
      </div>
      <ul className="flex min-h-[440px] w-full max-w-[900px] snap-x justify-start gap-4 overflow-x-auto md:justify-center">
        {videos.map((video) => (
          <li
            key={video.title}
            className="relative flex h-[440px] w-[247px] shrink-0 snap-center flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#161726]"
          >
            <div className="flex flex-1 items-center justify-center bg-gradient-to-b from-navy/60 to-transparent">
              <span className="flex size-14 items-center justify-center rounded-full bg-white/20">
                <Play aria-hidden className="size-6 fill-white" />
              </span>
            </div>
            <div className="p-4">
              <p className="font-bold">{video.title}</p>
              <p className="text-sm text-white/60">{video.mentee}</p>
            </div>
          </li>
        ))}
        {videos.length === 0 && (
          <li className="flex w-full items-center justify-center text-white/60">
            등록된 후기 영상이 없어요.
          </li>
        )}
      </ul>
    </section>
  );
}

/** 대표 멘토 탐색: 직무·산업 필터 + 멘토 카드 */
export function TutorMentors() {
  const [job, setJob] = useState(ALL);
  const [industry, setIndustry] = useState(ALL);
  const mentors = TUTOR_MENTORS.filter(
    (mentor) =>
      (job === ALL || mentor.job === job) && (industry === ALL || mentor.industry === industry),
  );

  return (
    <section className="bg-[#f6f7f9] px-4 py-20 md:py-24">
      <div className="mx-auto flex max-w-[1056px] flex-col gap-12">
        <h2 className="text-[28px] leading-[1.3] font-bold whitespace-pre-line text-[#111] md:text-[48px]">
          {"이미 그 길을 가본\n현직자가 맞춤형으로 가르쳐요"}
        </h2>
        <div className="flex flex-col gap-4">
          <h3 className="text-xl font-bold text-[#222] md:text-2xl">대표 멘토 탐색</h3>
          <div className="rounded-2xl bg-white">
            <FilterRow label="직무" options={TUTOR_JOB_FILTERS} value={job} onChange={setJob} />
            <div className="h-px bg-[#eee]" />
            <FilterRow
              label="산업"
              options={TUTOR_INDUSTRY_FILTERS}
              value={industry}
              onChange={setIndustry}
            />
          </div>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {mentors.map((mentor) => (
              <li key={mentor.name} className="flex flex-col rounded-2xl bg-white">
                <div className="flex items-center gap-3 px-5 pt-5 pb-4">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-accent text-lg font-bold text-navy">
                    {mentor.name.charAt(0)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xl font-bold text-[#222]">{mentor.name}</p>
                    <p className="truncate text-sm text-[#888]">
                      {mentor.job} · {mentor.industry}
                    </p>
                  </div>
                </div>
                <div className="mx-5 h-px bg-[#eee]" />
                <div className="flex flex-wrap gap-1.5 px-5 pt-3">
                  {mentor.tags.map((tag) => (
                    <span key={tag} className="rounded bg-accent px-2 text-sm leading-6 text-navy">
                      {tag}
                    </span>
                  ))}
                </div>
                <ul className="px-5 pt-2.5 pb-5 text-sm leading-normal text-[#888]">
                  {mentor.points.map((point) => (
                    <li key={point}>• {point}</li>
                  ))}
                </ul>
              </li>
            ))}
            {mentors.length === 0 && (
              <li className="col-span-full rounded-2xl bg-white py-16 text-center text-[#999]">
                조건에 맞는 멘토가 없어요.
              </li>
            )}
          </ul>
          <div className="flex flex-col items-center gap-4 rounded-2xl bg-white px-6 py-7 md:flex-row md:justify-between">
            <p className="text-center text-lg font-bold text-[#222] md:text-left">
              더 다양한 이력과 경험을 가진
              <br />
              멘토를 만나보세요
            </p>
            <TutorCtaButtons className="max-w-[480px]" />
          </div>
        </div>
      </div>
    </section>
  );
}

type FilterRowProps = {
  label: string;
  options: string[];
  value: string;
  onChange: (value: string) => void;
};

function FilterRow({ label, options, value, onChange }: FilterRowProps) {
  return (
    <div className="flex items-center gap-4 px-4 py-3 md:px-6">
      <span className="shrink-0 text-sm font-bold text-[#888]">{label}</span>
      <div className="flex [scrollbar-width:none] gap-1.5 overflow-x-auto">
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
            className={cn(
              "h-8 rounded-full px-3 text-sm whitespace-nowrap",
              value === option ? "bg-navy text-white" : "bg-[#f6f7f9] text-[#555]",
            )}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  );
}

/** 수업 구성: 패키지 탭 + 회차별 커리큘럼 + 요약 카드 */
export function TutorCurriculum() {
  const [selected, setSelected] = useState(1);
  const curriculum = TUTOR_CURRICULUMS[selected];

  return (
    <section className="bg-white px-4 py-20 md:py-32">
      <div className="mx-auto max-w-[1056px]">
        <div className="flex flex-col gap-4">
          <h2 className="text-[28px] leading-[1.3] font-bold text-[#111] md:text-[48px]">
            수업 구성을 미리 확인하세요
          </h2>
          <p className="text-lg text-[#777] md:text-2xl">
            24회차 기준 세부 커리큘럼 · 합격 마일스톤 포함
          </p>
        </div>

        <div role="tablist" className="mt-10 flex overflow-x-auto border-b border-[#ddd]">
          {TUTOR_CURRICULUMS.map((item, index) => (
            <button
              key={item.tab}
              type="button"
              role="tab"
              aria-selected={selected === index}
              onClick={() => setSelected(index)}
              className={cn(
                "flex-1 shrink-0 border-b-[3px] px-2 pb-2 text-sm font-semibold whitespace-nowrap md:text-base",
                selected === index
                  ? "border-primary text-[#222]"
                  : "border-transparent text-[#999]",
              )}
            >
              {item.tab}
            </button>
          ))}
        </div>

        <div className="mt-8 flex flex-col items-start gap-6 md:flex-row md:gap-11">
          <div
            role="tabpanel"
            className="w-full min-w-0 flex-1 overflow-hidden rounded-2xl border border-[#ddd]"
          >
            <div className="flex flex-col gap-3 bg-[#f6f7f9] px-6 py-5 md:flex-row md:items-center md:justify-between">
              <div>
                <p className="text-2xl font-bold text-[#222]">{curriculum.name}</p>
                <p className="text-[15px] font-semibold text-[#222]">{curriculum.summary}</p>
              </div>
              <div className="md:text-right">
                <p className="font-bold">
                  {curriculum.originalPrice && (
                    <span className="mr-2 text-xl text-[#aaa] line-through">
                      {curriculum.originalPrice}
                    </span>
                  )}
                  <span className="text-2xl text-[#222]">{curriculum.price}</span>
                </p>
                <p className="text-[15px] font-semibold text-[#222]">{curriculum.priceNote}</p>
              </div>
            </div>
            <ol className="flex flex-col gap-5 px-6 py-5">
              {curriculum.phases.map((phase, index) => (
                <li key={phase.title} className="flex flex-col gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="text-xl font-bold text-primary">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="font-bold text-[#111]">{phase.title}</span>
                    <span aria-hidden className="h-px flex-1 bg-[#eee]" />
                  </div>
                  <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {phase.items.map((item) => (
                      <li
                        key={item}
                        className="rounded-lg bg-[#f6f7f9] px-3 py-2 text-[13px] text-[#777]"
                      >
                        {item}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex w-full shrink-0 flex-col gap-6 rounded-[20px] border border-[#ddd] bg-white px-7 py-9 md:w-[300px]">
            <div className="flex flex-col gap-2">
              <p className="text-3xl font-bold text-[#222]">{curriculum.name}</p>
              <p className="text-sm text-[#555]">{curriculum.summary}</p>
            </div>
            <p className="text-sm text-[#777]">
              {curriculum.priceNote}
              <br />
              <span className="text-2xl font-bold text-[#222]">{curriculum.price}</span>
            </p>
            <button
              type="button"
              className="h-12 rounded bg-primary font-bold text-white hover:bg-primary/90"
            >
              바로 결제하기 →
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
