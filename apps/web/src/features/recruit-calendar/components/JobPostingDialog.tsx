"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ExternalLink, PenLine, Star, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { ROUTES } from "@/constants/routes";
import { useJobPosting } from "@/features/job-posting/api";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { PositionContent } from "@/features/job-posting/components/PostingContent";
import type { JobPosition, JobPosting } from "@/features/job-posting/types";
import { toDateKey, WEEKDAY_NAMES_KO } from "@/features/recruit-calendar/calendar";
import {
  isCustomPosting,
  removeCustomSchedule,
} from "@/features/recruit-calendar/custom-schedules";
import { formatDday } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 직무 목록에서 처음에 보여 줄 줄 수 */
const VISIBLE_POSITIONS = 8;

type JobPostingDialogProps = {
  posting: JobPosting | undefined;
  prev: JobPosting | undefined;
  next: JobPosting | undefined;
  isStarred: boolean;
  onToggleStar: (postingId: string) => void;
  onNavigate: (postingId: string) => void;
  onClose: () => void;
};

/**
 * 채용달력(PC)에서 공고를 누르면 여는 공고 창.
 * 회사·공고명·접수기간 → 모집 직무(직무별 마감, 자기소개서 쓰기) → 공고 원문 순서의 한 장짜리 창이다.
 * 화면 양끝 화살표로 이전·다음 공고로 넘어간다.
 */
export function JobPostingDialog({
  posting,
  prev,
  next,
  isStarred,
  onToggleStar,
  onNavigate,
  onClose,
}: JobPostingDialogProps) {
  // 목록의 공고에는 원문이 없어, 창을 열면 원문이 담긴 공고 한 건을 따로 받는다
  // 내가 추가한 일정은 서버에 없으므로 받지 않는다
  const detail = useJobPosting(posting && !isCustomPosting(posting.id) ? posting.id : null);
  const shown =
    detail.status === "ready" && posting ? keepListedPositions(detail.data, posting) : posting;

  return (
    <DialogPrimitive.Root open={Boolean(posting)} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 overflow-y-auto outline-none"
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          {posting && shown && (
            <>
              <div className="mx-auto w-[min(880px,calc(100vw-260px))] py-10">
                {/* 공고가 바뀌면 고른 직무·펼침 상태를 처음으로 되돌린다 */}
                <PostingCard
                  key={posting.id}
                  posting={shown}
                  loading={!isCustomPosting(posting.id) && detail.status === "loading"}
                  isStarred={isStarred}
                  onToggleStar={() => onToggleStar(posting.id)}
                />
              </div>
              <NavArrow side="left" posting={prev} onNavigate={onNavigate} />
              <NavArrow side="right" posting={next} onNavigate={onNavigate} />
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** 원문이 담긴 공고에서 달력 목록에 남은 직무(필터를 통과한 직무)만 보인다. 기간도 목록의 것을 쓴다 */
function keepListedPositions(detail: JobPosting, listed: JobPosting): JobPosting {
  const ids = new Set(listed.positions.map((position) => position.id));
  const positions = detail.positions.filter((position) => ids.has(position.id));
  if (positions.length === 0 || positions.length === detail.positions.length) return detail;
  return {
    ...detail,
    positions,
    employmentTypes: listed.employmentTypes,
    startAt: listed.startAt,
    endAt: listed.endAt,
  };
}

function PostingCard({
  posting,
  loading,
  isStarred,
  onToggleStar,
}: {
  posting: JobPosting;
  loading: boolean;
  isStarred: boolean;
  onToggleStar: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const positions = posting.positions;
  const selected = positions.find((position) => position.id === selectedId) ?? positions[0];
  const visible = showAll ? positions : positions.slice(0, VISIBLE_POSITIONS);
  const dday = posting.isRolling ? "수시" : formatDday(posting.endAt);

  return (
    <article className="relative rounded-xl bg-white">
      <header className="border-b border-[#eee] px-8 pt-8 pb-6">
        <DialogPrimitive.Close
          aria-label="닫기"
          className="absolute top-6 right-6 text-[#999] hover:text-[#333]"
        >
          <X aria-hidden className="size-6" />
        </DialogPrimitive.Close>
        <div className="flex items-center gap-2.5">
          <CompanyLogo companyName={posting.companyName} className="size-9 text-base" />
          <span className="text-[15px] font-semibold text-[#333]">{posting.companyName}</span>
          <span className="rounded bg-ivory px-1.5 py-0.5 text-xs text-[#777]">
            {posting.companyType}
          </span>
        </div>
        <DialogPrimitive.Title className="mt-3 pr-10 text-[22px] leading-8 font-bold text-[#222]">
          {posting.title}
        </DialogPrimitive.Title>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-[#555]">
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-xs font-bold",
              dday === "마감" ? "bg-[#eee] text-[#999]" : "bg-primary text-white",
            )}
          >
            {dday}
          </span>
          <span>{formatPeriod(posting)}</span>
        </p>
        <div className="mt-5 flex gap-2">
          {posting.applyUrl && (
            <a
              href={posting.applyUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-semibold text-white"
            >
              채용 홈페이지
              <ExternalLink aria-hidden className="size-4" />
            </a>
          )}
          {isCustomPosting(posting.id) && (
            <button
              type="button"
              onClick={() => removeCustomSchedule(posting.id)}
              className="flex h-10 items-center gap-1.5 rounded-md border border-[#ddd] px-4 text-sm text-destructive"
            >
              내 일정 삭제
            </button>
          )}
          <button
            type="button"
            aria-pressed={isStarred}
            onClick={onToggleStar}
            className="flex h-10 items-center gap-1.5 rounded-md border border-[#ddd] px-4 text-sm text-[#333]"
          >
            <Star
              aria-hidden
              className={cn("size-4", isStarred ? "fill-[#f5c242] text-[#f5c242]" : "text-[#999]")}
            />
            즐겨찾기
          </button>
        </div>
      </header>

      <section aria-labelledby="dialog-positions" className="px-8 pt-6">
        <h3 id="dialog-positions" className="text-base font-bold text-[#222]">
          모집 직무 <span className="text-primary">{positions.length}</span>
        </h3>
        <ul className="mt-3 divide-y divide-[#eee] border-y border-[#eee]">
          {visible.map((position) => (
            <PositionRow
              key={position.id}
              posting={posting}
              position={position}
              selected={position.id === selected?.id}
              onSelect={() => setSelectedId(position.id)}
            />
          ))}
        </ul>
        {positions.length > VISIBLE_POSITIONS && (
          <button
            type="button"
            onClick={() => setShowAll(!showAll)}
            className="mt-2 w-full py-2 text-sm text-[#777] hover:text-[#333]"
          >
            {showAll ? "접기" : `직무 ${positions.length - VISIBLE_POSITIONS}개 더보기`}
          </button>
        )}
      </section>

      {/* 내가 추가한 일정은 수집한 원문이 없다 */}
      {isCustomPosting(posting.id) ? (
        <div className="pb-8" />
      ) : (
        <section aria-labelledby="dialog-content" className="px-8 pt-8 pb-10">
          <h3 id="dialog-content" className="text-base font-bold text-[#222]">
            공고 원문
            {positions.length > 1 && selected && (
              <span className="ml-2 text-sm font-normal text-[#777]">{selected.name}</span>
            )}
          </h3>
          <div className="mt-3">
            <PositionContent position={selected} applyUrl={posting.applyUrl} loading={loading} />
          </div>
        </section>
      )}
    </article>
  );
}

function PositionRow({
  posting,
  position,
  selected,
  onSelect,
}: {
  posting: JobPosting;
  position: JobPosition;
  selected: boolean;
  onSelect: () => void;
}) {
  const writeHref = `${ROUTES.coverLetterNew}?jobId=${encodeURIComponent(posting.id)}&positionId=${encodeURIComponent(position.id)}`;
  const deadline = position.isRolling
    ? "수시"
    : position.endAt
      ? `~${formatMonthDay(position.endAt)}`
      : "";

  return (
    <li className={cn("flex items-center gap-3 py-3 pl-2", selected && "bg-accent/60")}>
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected}
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
      >
        <span className="w-12 shrink-0 text-xs text-[#999]">{position.employmentType}</span>
        <span className="min-w-0 flex-1 truncate text-[15px] text-[#333]">{position.name}</span>
        {position.questions.length > 0 && (
          <span className="shrink-0 text-xs text-primary">문항 {position.questions.length}</span>
        )}
        <span className="w-12 shrink-0 text-right text-xs text-[#999]">{deadline}</span>
      </button>
      <Link
        href={writeHref}
        className="flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary/40 px-3 text-sm text-primary hover:bg-accent"
      >
        <PenLine aria-hidden className="size-3.5" />
        자소서 쓰기
      </Link>
    </li>
  );
}

/** 2026.10.07(수) ~ 2026.10.21(화) 23:59 */
function formatPeriod(posting: JobPosting) {
  const start = formatDay(posting.startAt);
  if (posting.isRolling) return `${start} ~ 채용 시 마감`;
  return `${start} ~ ${formatDay(posting.endAt)} 23:59`;
}

function formatDay(iso: string) {
  const key = toDateKey(iso);
  const weekday = WEEKDAY_NAMES_KO[new Date(`${key}T00:00:00Z`).getUTCDay()];
  return `${key.replaceAll("-", ".")}(${weekday})`;
}

function formatMonthDay(iso: string) {
  const [, month, day] = toDateKey(iso).split("-");
  return `${month}.${day}`;
}

function NavArrow({
  side,
  posting,
  onNavigate,
}: {
  side: "left" | "right";
  posting: JobPosting | undefined;
  onNavigate: (postingId: string) => void;
}) {
  if (!posting) return null;
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      onClick={() => onNavigate(posting.id)}
      aria-label={`${side === "left" ? "이전" : "다음"} 공고: ${posting.companyName}`}
      className={cn(
        "fixed top-1/2 flex w-[110px] -translate-y-1/2 flex-col items-center gap-2 text-white",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <Icon aria-hidden className="size-14" strokeWidth={1.5} />
      <span className="truncate text-sm">{posting.companyName}</span>
    </button>
  );
}
