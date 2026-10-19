"use client";

import { useEffect, useState } from "react";

import { HERO_MAJORS } from "@/features/company-recommend/constants";
import { cn } from "@/lib/utils";

const ROTATE_MS = 2000;

/** 상단 소개: 전공명이 일정 간격으로 바뀐다. */
export function RecommendHero() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(
      () => setIndex((prev) => (prev + 1) % HERO_MAJORS.length),
      ROTATE_MS,
    );
    return () => window.clearInterval(timer);
  }, []);

  return (
    <section className="flex min-h-[400px] flex-col items-center justify-center bg-[#303263] px-4 py-12 text-center text-white md:h-[50vh]">
      <p className="mb-5 text-lg text-[#999] md:text-[30px]">
        [선배들이 많이 지원한 100개 기업 분석]
      </p>
      <h1 className="flex flex-col items-center text-[32px] font-bold md:flex-row md:items-baseline md:text-[60px]">
        <span aria-live="polite" className="relative h-[48px] overflow-hidden md:mr-5 md:h-[72px]">
          {HERO_MAJORS.map((major, majorIndex) => (
            <span
              key={major.name}
              className={cn(
                "block text-[30px] leading-[48px] transition-transform duration-500 md:text-[56px] md:leading-[72px]",
                major.color,
              )}
              style={{ transform: `translateY(-${index * 100}%)` }}
              aria-hidden={majorIndex !== index}
            >
              {major.name}
            </span>
          ))}
        </span>
        <span>, 어디 취직해?🤔</span>
      </h1>
      <p className="mt-5 text-sm leading-normal md:text-base">
        막 취업 준비를 시작하셨나요?
        <br />
        앞으로 지원할 기업들과 직무를 미리 파악한다면 취업까지의 시간을 줄일 수 있답니다.
        <br />
        선배들이 많이 지원한 기업/직무를 보고 앞으로의 취업 계획을 세워보세요.
      </p>
    </section>
  );
}
