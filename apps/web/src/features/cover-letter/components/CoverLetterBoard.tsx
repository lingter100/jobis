"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, ChevronUp, PanelLeft, PenLine, Plus, Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import {
  LIST_VIEW_MODES,
  PROGRESS_BOARD,
  type ProgressColumn,
} from "@/features/cover-letter/constants";
import type { CoverLetterProgress } from "@/features/cover-letter/types";
import type { DraftSummary } from "../api";
import { useCoverLetters } from "../use-cover-letters";
import { cn } from "@/lib/utils";

const SORT_OPTIONS = ["최근 수정순", "제목순", "생성일순"] as const;
type SortOption = (typeof SORT_OPTIONS)[number];

function sortCoverLetters(list: DraftSummary[], sort: SortOption) {
  const sorted = [...list];
  if (sort === "제목순") return sorted.sort((a, b) => a.title.localeCompare(b.title, "ko"));
  if (sort === "생성일순") return sorted.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** 자소서 목록 (스케쥴러 보기): 검색·정렬 영역 + 지원 단계별 칸 */
export function CoverLetterBoard() {
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<SortOption>("최근 수정순");
  const saved = useCoverLetters();

  const coverLetters = useMemo(() => {
    const trimmed = keyword.trim();
    const filtered = trimmed
      ? saved.data.filter((letter) => letter.title.includes(trimmed))
      : saved.data;
    return sortCoverLetters(filtered, sort);
  }, [keyword, sort, saved.data]);

  const byProgress = (progress: CoverLetterProgress) =>
    progress === "writing" ? coverLetters : [];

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
                자기소개서 <span className="text-primary">{saved.data.length}</span>
              </h1>
              <span className="text-sm text-[#777]">중앙에 저장한 문서 {saved.data.length}개</span>
            </div>
          </div>

          <label className="mt-3 flex h-14 items-center rounded-md bg-[#f5f5f5] px-4 md:px-6">
            <span className="sr-only">자기소개서 검색</span>
            <input
              type="search"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="자기소개서 제목을 검색하세요"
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

      {saved.loading && <p role="status">저장된 자기소개서를 불러오는 중입니다…</p>}
      {!saved.loading && !saved.authenticated && (
        <p>로그인하면 저장된 자기소개서를 볼 수 있습니다.</p>
      )}
      {saved.error && (
        <p role="alert">
          {saved.error}{" "}
          <button onClick={saved.refresh} className="underline">
            다시 불러오기
          </button>
        </p>
      )}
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
  byProgress: (progress: CoverLetterProgress) => DraftSummary[];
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
  coverLetters: DraftSummary[];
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
              <Link
                href={`${ROUTES.coverLetterNew}?${new URLSearchParams({ letterId: letter.id, ...(letter.jobPostingId ? { jobId: letter.jobPostingId } : {}), ...(letter.positionId ? { positionId: letter.positionId } : {}) })}`}
                className="block rounded-sm border border-[#eee] bg-[#f7f7f7] px-3 py-4 text-[15px] text-[#333] hover:border-primary"
              >
                {letter.title}
                <span className="mt-1 block text-xs text-[#777]">문항 {letter.itemCount}개</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
