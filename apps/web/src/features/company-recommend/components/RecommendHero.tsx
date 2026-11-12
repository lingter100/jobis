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
    <section className="border-b border-[#ececea] px-5 py-6 text-[#1c1d22]">
      <p className="mb-1 text-xs text-[#8a8c95]">[선배들이 많이 지원한 100개 기업 분석]</p>
      <h2 className="flex flex-wrap items-baseline text-[20px] leading-[30px] font-[650] tracking-[-0.01em]">
        <span aria-live="polite" className="relative h-[30px] overflow-hidden">
          {HERO_MAJORS.map((major, majorIndex) => (
            <span
              key={major.name}
              className={cn("block leading-[30px] transition-transform duration-500", major.color)}
              style={{ transform: `translateY(-${index * 100}%)` }}
              aria-hidden={majorIndex !== index}
            >
              {major.name}
            </span>
          ))}
        </span>
        <span>, 어디 취직해?</span>
      </h2>
      <p className="mt-2 text-[13px] leading-[1.6] text-[#5c5e68]">
        막 취업 준비를 시작하셨나요?
        <br />
        앞으로 지원할 기업들과 직무를 미리 파악한다면 취업까지의 시간을 줄일 수 있답니다.
        <br />
        선배들이 많이 지원한 기업/직무를 보고 앞으로의 취업 계획을 세워보세요.
      </p>
    </section>
  );
}
