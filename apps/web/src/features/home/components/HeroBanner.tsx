"use client";

import { useState } from "react";
import { Plus } from "lucide-react";

import { MOCK_HOME_BANNERS } from "@/features/home/mocks/home";

/** 메인 배너 슬라이드 (PC 1200×280) */
export function HeroBanner() {
  const [index, setIndex] = useState(0);
  const banner = MOCK_HOME_BANNERS[index];
  const total = MOCK_HOME_BANNERS.length;

  return (
    <section
      aria-label="주요 채용 배너"
      className="relative h-[280px] overflow-hidden rounded-lg bg-accent"
    >
      <div className="flex h-full items-center">
        {/* 배너 이미지 자리 */}
        <div aria-hidden className="h-full w-[45%] bg-mint/30" />
        <div className="flex flex-col gap-4 px-10">
          <div>
            <p className="text-xl font-semibold text-navy">{banner.eyebrow}</p>
            <p className="mt-1 text-[32px] leading-[44px] font-bold whitespace-pre-line text-navy">
              {banner.title}
            </p>
          </div>
          <dl className="text-base leading-7 text-navy">
            <div className="flex gap-1">
              <dt className="font-bold">채용일정 :</dt>
              <dd>{banner.schedule}</dd>
            </div>
            <div className="flex gap-1">
              <dt className="font-bold">모집부문 :</dt>
              <dd>{banner.fields}</dd>
            </div>
          </dl>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setIndex((index + 1) % total)}
        className="absolute right-5 bottom-5 flex items-center gap-3 rounded-full bg-white/90 px-4 py-1.5 text-sm text-[#555]"
        aria-label="다음 배너"
      >
        <span>
          <strong className="text-foreground">{index + 1}</strong> / {total}
        </span>
        <Plus aria-hidden className="size-4" />
      </button>
    </section>
  );
}
