"use client";

import { useState } from "react";
import Link from "next/link";
import { CalendarDays, Gift, MapPin, Star, Wallet } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { Training } from "@/features/training/types";
import { formatDday } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 26/10/01 */
function formatShortDate(date: string) {
  const [year, month, day] = date.split("-");
  return `${year?.slice(2)}/${month}/${day}`;
}

/** 시작일~종료일을 "2개월 18일" 형태로 */
function formatDuration(startDate: string, endDate: string) {
  const start = new Date(`${startDate}T00:00:00`);
  const end = new Date(`${endDate}T00:00:00`);
  let months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();
  if (days < 0) {
    months -= 1;
    days += new Date(end.getFullYear(), end.getMonth(), 0).getDate();
  }
  return [months > 0 && `${months}개월`, days > 0 && `${days}일`].filter(Boolean).join(" ");
}

type TrainingListItemProps = {
  training: Training;
};

/** 교육 한 건: 기관 | 강조·교육명·요약 | 형식·기간·비용·혜택 | 신청 마감 | 즐겨찾기 */
export function TrainingListItem({ training }: TrainingListItemProps) {
  // 즐겨찾기 저장은 API 연동 시 붙인다.
  const [bookmarked, setBookmarked] = useState(false);

  return (
    <article className="relative rounded-lg border border-[#ddd] bg-white hover:bg-[#fafafa] md:h-[136px]">
      {/* 교육 상세 화면이 생기기 전까지 준비 중 화면으로 연결한다. */}
      <Link href={ROUTES.comingSoon} className="absolute inset-0 rounded-lg">
        <span className="sr-only">{training.title} 자세히 보기</span>
      </Link>
      <div className="pointer-events-none relative flex h-full flex-col gap-3 p-4 pr-14 md:flex-row md:items-center md:gap-0 md:py-5 md:pr-20 md:pl-8">
        <p className="truncate text-[13px] text-[#555] md:w-[108px]">
          <span className="sr-only">교육 기관: </span>
          {training.institution}
        </p>
        <div className="flex flex-col gap-1 md:ml-4 md:w-[354px]">
          {training.highlight && (
            <span className="flex h-[22px] w-fit items-center rounded bg-accent px-2 text-[13px] text-[#555]">
              {training.highlight}
            </span>
          )}
          <h3 className="text-[15px] font-semibold text-black">{training.title}</h3>
          <p className="text-sm text-[#555]">{training.summary}</p>
        </div>
        <dl className="flex flex-col gap-1 text-[13px] text-[#333] md:ml-[18px] md:w-[228px]">
          <InfoRow icon={MapPin} label="강의 형식">
            {training.format}
          </InfoRow>
          <InfoRow icon={CalendarDays} label="교육 기간">
            {formatShortDate(training.startDate)} - {formatShortDate(training.endDate)}(
            {formatDuration(training.startDate, training.endDate)})
          </InfoRow>
          <InfoRow icon={Wallet} label="비용">
            {training.cost}
          </InfoRow>
          <InfoRow icon={Gift} label="혜택">
            {training.benefits.join(", ")}
          </InfoRow>
        </dl>
        <p className="text-[13px] text-[#333] md:ml-2 md:w-[100px] md:text-right">
          <span className="sr-only">신청 마감 </span>
          {formatDday(training.applyEndAt)}
        </p>
      </div>
      <button
        type="button"
        aria-pressed={bookmarked}
        aria-label={bookmarked ? "이 교육 즐겨찾기 해제" : "이 교육 즐겨찾기 추가하기"}
        onClick={() => setBookmarked((prev) => !prev)}
        className="absolute top-4 right-4 z-10 w-8 p-1 md:top-1/2 md:right-8 md:-translate-y-1/2"
      >
        <Star
          aria-hidden
          className={cn(
            "size-6",
            bookmarked ? "fill-[#ffc634] text-[#ffc634]" : "fill-[#ddd] text-[#ddd]",
          )}
        />
      </button>
    </article>
  );
}

type InfoRowProps = {
  icon: typeof MapPin;
  label: string;
  children: React.ReactNode;
};

function InfoRow({ icon: Icon, label, children }: InfoRowProps) {
  return (
    <div className="flex items-center gap-2">
      <dt>
        <Icon aria-hidden className="size-4 text-[#999]" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}
