"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  PanelLeft,
  PenLine,
  Plus,
  Search,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import {
  LIST_VIEW_MODES,
  PROGRESS_BOARD,
  SORT_OPTIONS,
  type ProgressColumn,
} from "@/features/cover-letter/constants";
import { MOCK_COVER_LETTERS } from "@/features/cover-letter/mocks/cover-letters";
import type { CoverLetter, CoverLetterProgress } from "@/features/cover-letter/types";
import { cn } from "@/lib/utils";

type SortOption = (typeof SORT_OPTIONS)[number];

function sortCoverLetters(list: CoverLetter[], sort: SortOption) {
  const sorted = [...list];
  if (sort === "제목순") return sorted.sort((a, b) => a.title.localeCompare(b.title, "ko"));
  if (sort === "생성일순") return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sorted.sort((a, b) => (a.deadlineAt ?? "").localeCompare(b.deadlineAt ?? ""));
}

/** 자소서 목록 (스케쥴러 보기): 검색·정렬 영역 + 지원 단계별 칸 */
export function CoverLetterBoard() {
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<SortOption>("공고 마감일순");

  const coverLetters = useMemo(() => {
    const trimmed = keyword.trim();
    const filtered = trimmed
      ? MOCK_COVER_LETTERS.filter((letter) =>
          [letter.title, letter.companyName ?? ""].some((text) => text.includes(trimmed)),
        )
      : MOCK_COVER_LETTERS;
    return sortCoverLetters(filtered, sort);
  }, [keyword, sort]);

  const byProgress = (progress: CoverLetterProgress) =>
    coverLetters.filter((letter) => letter.progress === progress);

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="자소서 검색"
        className="overflow-hidden rounded-lg border border-[#ddd] bg-white"
      >
        <ViewModeBar />

        <div className="px-4 pt-5 pb-4 md:px-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-bold text-[#333]">
                자기소개서 <span className="text-primary">{MOCK_COVER_LETTERS.length}</span>
              </h1>
              <button
                type="button"
                className="flex items-center gap-1.5 rounded-full border border-primary/30 bg-accent px-3 py-1.5 text-sm text-[#555]"
              >
                <CalendarDays aria-hidden className="size-4" />
                2026 하반기 2026.08.01~2027.01.31
                <ChevronDown aria-hidden className="size-4" />
              </button>
            </div>
            <Link href={ROUTES.comingSoon} className="text-sm text-[#777]">
              삭제한 문서 (0)
            </Link>
          </div>

          <label className="mt-3 flex h-14 items-center rounded-md bg-[#f5f5f5] px-4 md:px-6">
            <span className="sr-only">자기소개서 검색</span>
            <input
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="기업명, 자기소개서 내용을 검색하세요"
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[#aaa]"
            />
            <Search aria-hidden className="size-6 text-[#aaa]" />
          </label>

          <ul className="mt-4 flex items-center text-sm">
            {SORT_OPTIONS.map((option, index) => (
              <li key={option} className="flex items-center">
                {index > 0 && <span aria-hidden className="mx-3 h-3 w-px bg-[#ddd]" />}
                <button
                  type="button"
                  aria-pressed={sort === option}
                  onClick={() => setSort(option)}
                  className={sort === option ? "text-primary" : "text-[#777]"}
                >
                  {option}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[620fr_924fr_316fr]">
        {PROGRESS_BOARD.map((box) => (
          <section
            key={box.id}
            className={cn(
              "rounded-lg border border-[#ddd] bg-white px-4",
              box.stacked ? "flex flex-col" : "grid gap-x-4 md:auto-cols-fr md:grid-flow-col",
            )}
          >
            {box.columns.map((column, index) => (
              <BoardColumn
                key={column.title}
                column={column}
                wide={box.stacked}
                showCreate={box.id === "writing" && index === 0}
                byProgress={byProgress}
              />
            ))}
          </section>
        ))}
      </div>

      <Link
        href={ROUTES.coverLetterNew}
        aria-label="새 자기소개서 쓰기"
        className="fixed right-6 bottom-6 z-30 flex size-[72px] items-center justify-center rounded-full bg-primary text-white shadow-lg md:right-10 md:bottom-10"
      >
        <PenLine aria-hidden className="size-8" />
      </Link>
    </div>
  );
}

/** 보기 방식 선택 띠 (스케쥴러 보기만 제공) */
function ViewModeBar() {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative bg-navy px-4 md:px-7">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex h-11 items-center gap-2 text-sm text-white"
      >
        <PanelLeft aria-hidden className="size-4" />
        {LIST_VIEW_MODES[0]}
        <ChevronDown aria-hidden className="size-4" />
      </button>
      {open && (
        <ul className="absolute top-full left-4 z-10 w-44 rounded-md border border-[#ddd] bg-white py-1 shadow-md md:left-7">
          {LIST_VIEW_MODES.map((mode, index) => (
            <li key={mode}>
              <button
                type="button"
                disabled={index > 0}
                onClick={() => setOpen(false)}
                className="flex w-full items-center justify-between px-3 py-2 text-sm text-[#333] hover:bg-ivory disabled:text-[#bbb]"
              >
                {mode}
                {index === 0 && <Check aria-hidden className="size-4 text-primary" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type BoardColumnProps = {
  column: ProgressColumn;
  /** 넓은 칸: 카드를 두 줄로 놓는다 */
  wide?: boolean;
  showCreate: boolean;
  byProgress: (progress: CoverLetterProgress) => CoverLetter[];
};

function BoardColumn({ column, wide, showCreate, byProgress }: BoardColumnProps) {
  return (
    <div>
      <div className="relative flex h-[62px] items-center justify-center border-b border-[#eee]">
        <h2 className="text-lg font-semibold text-[#333]">{column.title}</h2>
        {showCreate && (
          <Link
            href={ROUTES.coverLetterNew}
            className="absolute right-0 flex h-9 items-center gap-1 rounded-sm border border-primary px-3 text-sm text-primary"
          >
            <Plus aria-hidden className="size-4" />
            만들기
          </Link>
        )}
      </div>
      {column.groups.map((group) => (
        <ProgressGroupList
          key={group.progress}
          label={group.label}
          coverLetters={byProgress(group.progress)}
          wide={wide}
        />
      ))}
    </div>
  );
}

function ProgressGroupList({
  label,
  coverLetters,
  wide,
}: {
  label: string;
  coverLetters: CoverLetter[];
  wide?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const Arrow = open ? ChevronDown : ChevronUp;

  return (
    <div className="min-h-[140px] py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between py-2 text-[15px] text-[#555]"
      >
        {label} ({coverLetters.length})
        <Arrow aria-hidden className="size-4 text-[#999]" />
      </button>
      {open && coverLetters.length > 0 && (
        <ul className={cn("mt-2 grid gap-2", wide && "sm:grid-cols-2")}>
          {coverLetters.map((letter) => (
            <li key={letter.id}>
              {/* 저장된 자소서 편집은 API 연동 시 자소서 ID로 연결한다. */}
              <Link
                href={`${ROUTES.coverLetterNew}?jobId=${letter.jobPostingId ?? ""}&positionId=${letter.positionId ?? ""}`}
                className="block rounded-sm border border-[#eee] bg-[#f7f7f7] px-3 py-4 text-[15px] text-[#333] hover:border-primary"
              >
                {letter.title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
