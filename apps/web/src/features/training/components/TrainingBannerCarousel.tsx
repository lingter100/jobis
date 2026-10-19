"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { MOCK_TRAINING_BANNERS } from "@/features/training/mocks/trainings";

/** 상단 교육 배너. 배너 이미지 연동 전까지 문구로 채운다. */
export function TrainingBannerCarousel() {
  const [index, setIndex] = useState(0);
  const total = MOCK_TRAINING_BANNERS.length;
  const banner = MOCK_TRAINING_BANNERS[index];
  if (!banner) return null;

  const move = (step: number) => setIndex((prev) => (prev + step + total) % total);

  return (
    <section
      aria-roledescription="carousel"
      aria-label="추천 교육"
      className="relative mx-auto mt-4 overflow-hidden bg-navy text-white md:mt-10 md:max-w-[1200px] md:rounded-xl"
    >
      <div className="flex h-[220px] flex-col justify-center px-6 pb-10 md:h-[200px] md:px-[160px] md:pb-0">
        <p className="mb-2 text-xs text-white/70">{banner.institution}</p>
        <p className="text-lg leading-snug font-bold whitespace-pre-line md:text-[28px]">
          {banner.title}
        </p>
        <p className="mt-3 text-[13px] whitespace-pre-line text-white/90 md:text-lg">
          {banner.description}
        </p>
      </div>
      <div className="absolute right-4 bottom-4 flex h-10 w-[123px] items-center justify-center rounded-full border border-[#eee] bg-white text-sm">
        <button
          type="button"
          aria-label="이전 배너"
          onClick={() => move(-1)}
          className="absolute left-3 p-1.5 text-[#777]"
        >
          <ChevronLeft aria-hidden className="size-5" />
        </button>
        <span className="text-[#333]">{index + 1}</span>
        <span className="ml-1 text-[#777]">/ {total}</span>
        <button
          type="button"
          aria-label="다음 배너"
          onClick={() => move(1)}
          className="absolute right-3 p-1.5 text-[#777]"
        >
          <ChevronRight aria-hidden className="size-5" />
        </button>
      </div>
    </section>
  );
}
