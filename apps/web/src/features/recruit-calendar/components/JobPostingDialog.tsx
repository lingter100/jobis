"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, ExternalLink, PenLine, X } from "lucide-react";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { Dialog as DialogPrimitive } from "radix-ui";

import { ROUTES } from "@/constants/routes";
import { useJobPosting } from "@/features/job-posting/api";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { PositionContent } from "@/features/job-posting/components/PostingContent";
import type { JobPosition, JobPosting } from "@/features/job-posting/types";
import { toDateKey, WEEKDAY_NAMES_KO } from "@/features/recruit-calendar/calendar";
import { formatDateTime, formatDday } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 직무 목록에서 처음에 보여 줄 줄 수 */
const VISIBLE_POSITIONS = 8;

type JobPostingDialogProps = {
  posting: JobPosting | undefined;
  prev: JobPosting | undefined;
  next: JobPosting | undefined;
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
  onNavigate,
  onClose,
}: JobPostingDialogProps) {
  // 목록의 공고에는 원문이 없어, 창을 열면 원문이 담긴 공고 한 건을 따로 받는다
  const detail = useJobPosting(posting ? posting.id : null);
  const shown =
    detail.status === "ready" && posting ? keepListedPositions(detail.data, posting) : posting;

  return (
    <DialogPrimitive.Root open={Boolean(posting)} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-[#1c1d22]/40" />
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
                  loading={detail.status === "loading"}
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

function PostingCard({ posting, loading }: { posting: JobPosting; loading: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const positions = posting.positions;
  const selected = positions.find((position) => position.id === selectedId) ?? positions[0];
  const visible = showAll ? positions : positions.slice(0, VISIBLE_POSITIONS);
  const dday = posting.isRolling ? "수시" : formatDday(posting.endAt);

  return (
    <article className="relative rounded-md border border-[#ececea] bg-white text-[14px] text-[#1c1d22]">
      <header className="border-b border-[#ececea] px-7 pt-6 pb-5">
        <DialogPrimitive.Close
          aria-label="닫기"
          className="absolute top-4 right-4 grid size-8 place-items-center rounded-[5px] text-[#8a8c95] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
        >
          <X aria-hidden className="size-4" />
        </DialogPrimitive.Close>
        <div className="flex items-center gap-2.5">
          <CompanyLogo
            companyName={posting.companyName}
            className="size-6 rounded-[4px] border border-[#ececea] bg-white text-[11px]"
          />
          <span className="text-[14px] font-semibold text-[#1c1d22]">{posting.companyName}</span>
          <span className="rounded-[4px] bg-[#f6f6f4] px-1.5 py-0.5 text-[12px] text-[#5c5e68]">
            {posting.companyType}
          </span>
        </div>
        <DialogPrimitive.Title className="mt-2.5 pr-10 text-[19px] leading-[1.3] font-[650] tracking-[-0.01em] text-[#1c1d22]">
          {posting.title}
        </DialogPrimitive.Title>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-[#5c5e68] tabular-nums">
          <span
            className={cn(
              "rounded-[4px] px-1.5 py-0.5 text-[12px] font-semibold",
              dday === "마감" ? "bg-[#f6f6f4] text-[#8a8c95]" : "bg-[#e6f1f5] text-[#0e7596]",
            )}
          >
            {dday}
          </span>
          <span>{formatPeriod(posting)}</span>
        </p>
        <div className="mt-4 flex gap-2">
          {posting.applyUrl && (
            <a
              href={posting.applyUrl}
              target="_blank"
              rel="noreferrer"
              className="flex h-9 items-center gap-1.5 rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d]"
            >
              채용 홈페이지
              <ExternalLink aria-hidden className="size-3.5" />
            </a>
          )}
          <FavoriteButton
            postingId={posting.id}
            className="h-9 px-3.5 font-semibold text-[#1c1d22]"
          />
        </div>
        <FavoritesNotice />
      </header>

      <section aria-labelledby="dialog-positions" className="px-7 pt-5">
        <h3 id="dialog-positions" className="text-[13px] font-semibold text-[#5c5e68]">
          모집 직무 <span className="text-[#1c1d22] tabular-nums">{positions.length}</span>
        </h3>
        <ul className="mt-2 divide-y divide-[#f3f3f1] border-y border-[#ececea]">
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
            className="mt-1 h-8 w-full rounded-[5px] text-[13px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
          >
            {showAll ? "접기" : `직무 ${positions.length - VISIBLE_POSITIONS}개 더보기`}
          </button>
        )}
      </section>

      <section aria-labelledby="dialog-content" className="px-7 pt-6 pb-8">
        <h3 id="dialog-content" className="text-[13px] font-semibold text-[#5c5e68]">
          공고 원문
          {positions.length > 1 && selected && (
            <span className="ml-2 text-[13px] font-normal text-[#8a8c95]">{selected.name}</span>
          )}
        </h3>
        <div className="mt-3">
          <PositionContent position={selected} applyUrl={posting.applyUrl} loading={loading} />
        </div>
      </section>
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
    <li
      className={cn(
        "flex min-h-[42px] items-center gap-3 px-2 hover:bg-[#f8f8f6]",
        selected && "bg-[#f1f1ee] hover:bg-[#f1f1ee]",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected}
        className="flex min-w-0 flex-1 items-center gap-3 self-stretch text-left"
      >
        <span className="w-12 shrink-0 text-[12px] text-[#8a8c95]">{position.employmentType}</span>
        <span className="min-w-0 flex-1 truncate text-[14px] text-[#1c1d22]">{position.name}</span>
        {position.questions.length > 0 && (
          <span className="shrink-0 text-[12px] text-[#0e7596] tabular-nums">
            문항 {position.questions.length}
          </span>
        )}
        <span className="w-12 shrink-0 text-right text-[12px] text-[#8a8c95] tabular-nums">
          {deadline}
        </span>
      </button>
      <Link
        href={writeHref}
        className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-[#d8d8d4] bg-white px-2.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
      >
        <PenLine aria-hidden className="size-3.5 text-[#5c5e68]" />
        자소서 쓰기
      </Link>
    </li>
  );
}

/** 수집일을 접수 시작일로 오인하지 않고, 수집한 마감 시각을 표시한다. */
function formatPeriod(posting: JobPosting) {
  const start = posting.tags?.includes("시작일 미표기")
    ? "원문에 시작일 미표기"
    : formatDay(posting.startAt);
  if (posting.isRolling) return `${start} ~ 채용 시 마감`;
  return `${start} ~ ${formatDateTime(posting.endAt)}`;
}

function formatDay(iso: string) {
  // 마감 시각(formatDateTime)과 같은 "2026년 11월 16일" 꼴로 맞춘다.
  const key = toDateKey(iso);
  const [year, month, day] = key.split("-").map(Number);
  const weekday = WEEKDAY_NAMES_KO[new Date(`${key}T00:00:00Z`).getUTCDay()];
  return `${year}년 ${month}월 ${day}일(${weekday})`;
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
        "fixed top-1/2 flex w-[110px] -translate-y-1/2 flex-col items-center gap-1.5 rounded-md py-2 text-white/85 hover:text-white",
        side === "left" ? "left-2" : "right-2",
      )}
    >
      <Icon aria-hidden className="size-9" strokeWidth={1.5} />
      <span className="max-w-full truncate text-[13px]">{posting.companyName}</span>
    </button>
  );
}
