"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Columns3,
  FileText,
  List,
  LockKeyhole,
  Plus,
  Search,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { DraftSummary } from "../api";
import { useCoverLetters } from "../use-cover-letters";
import { cn } from "@/lib/utils";

const SORT_OPTIONS = ["최근 수정순", "제목순", "생성일순"] as const;
type SortOption = (typeof SORT_OPTIONS)[number];
const STAGES = ["작성 중", "서류전형", "1차 전형", "2차 전형", "최종전형"] as const;

function draftHref(letter: DraftSummary) {
  const query = new URLSearchParams({ letterId: letter.id });
  if (letter.jobPostingId) query.set("jobId", letter.jobPostingId);
  if (letter.positionId) query.set("positionId", letter.positionId);
  return `${ROUTES.coverLetterNew}?${query}`;
}

export function CoverLetterBoard() {
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<SortOption>("최근 수정순");
  const [view, setView] = useState<"board" | "list">("board");
  const saved = useCoverLetters();
  const letters = useMemo(() => {
    const query = keyword.normalize("NFKC").trim().toLowerCase();
    return saved.data
      .filter((letter) => letter.title.normalize("NFKC").toLowerCase().includes(query))
      .sort((a, b) =>
        sort === "제목순"
          ? a.title.localeCompare(b.title, "ko")
          : sort === "생성일순"
            ? b.createdAt.localeCompare(a.createdAt)
            : b.updatedAt.localeCompare(a.updatedAt),
      );
  }, [keyword, sort, saved.data]);

  return (
    <div className="mx-auto w-full max-w-[1440px] text-[#20242c]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-[34px]">
            자기소개서 <span className="ml-1 text-2xl text-[#747b86]">{saved.data.length}</span>
          </h1>
          <p className="mt-2 text-base font-medium text-[#525b68]">
            작성부터 전형 결과까지, 지원 현황을 한곳에서 관리하세요.
          </p>
          <p className="mt-1 text-sm leading-6 text-[#667085]">
            최종 제출은 각 기업 채용 페이지에서 진행해 주세요.
          </p>
        </div>
        <Link
          href={ROUTES.coverLetterNew}
          className="inline-flex min-h-12 items-center gap-2 rounded-lg bg-primary px-5 text-base font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <Plus aria-hidden className="size-5" />
          새로 작성
        </Link>
      </header>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-11 w-full items-center gap-3 rounded-lg border border-[#d8dde5] px-4 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/10 lg:max-w-[620px]">
          <Search aria-hidden className="size-5 shrink-0 text-[#667085]" />
          <span className="sr-only">자기소개서 제목 검색</span>
          <input
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="자기소개서 제목 검색"
            className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none placeholder:text-[#667085]"
          />
        </label>
        <div className="flex flex-wrap items-center gap-4">
          <select
            aria-label="자기소개서 정렬"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortOption)}
            className="min-h-11 rounded-lg bg-white px-2 text-sm font-medium outline-offset-2"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
          <div
            role="group"
            aria-label="자기소개서 보기 방식"
            className="inline-flex rounded-lg bg-[#f4f5f7] p-1"
          >
            {(
              [
                { value: "list", label: "목록 보기", icon: List },
                { value: "board", label: "단계별 보기", icon: Columns3 },
              ] as const
            ).map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => setView(value)}
                className={cn(
                  "inline-flex min-h-10 items-center gap-2 rounded-md border px-3 text-sm font-medium",
                  view === value
                    ? "border-[#d8dde5] bg-white text-[#20242c]"
                    : "border-transparent text-[#667085] hover:text-primary",
                )}
              >
                <Icon aria-hidden className={cn("size-5", view === value && "text-primary")} />
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {saved.loading ? (
        <p role="status" className="mt-6 rounded-lg border p-4 text-sm text-[#667085]">
          저장된 자기소개서를 불러오는 중입니다…
        </p>
      ) : (
        !saved.authenticated && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-[#d8dde5] px-4 py-3 text-sm text-[#525b68]">
            <LockKeyhole aria-hidden className="size-5 shrink-0" />
            <p>로그인하면 저장한 자기소개서와 지원 현황을 확인할 수 있어요.</p>
            <Link
              href={ROUTES.auth}
              className="ml-auto inline-flex min-h-8 items-center gap-2 font-semibold text-[#20242c]"
            >
              로그인 <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        )
      )}
      {saved.error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-[#667085]"
        >
          {saved.error}{" "}
          <button
            type="button"
            onClick={saved.refresh}
            className="ml-2 font-semibold text-primary underline"
          >
            다시 불러오기
          </button>
        </div>
      )}
      {keyword.trim() &&
        !saved.loading &&
        !saved.error &&
        saved.authenticated &&
        !letters.length && (
          <p role="status" className="mt-4 text-sm text-[#667085]">
            검색 결과가 없습니다. 다른 제목으로 검색해 주세요.
          </p>
        )}

      <section aria-label="지원 단계별 현황" className="mt-5">
        <div className="mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="text-xl font-bold">
            {view === "board" ? "지원 단계별 현황" : "내 자기소개서"}
          </h2>
          <p className="text-sm text-[#667085]">저장한 문서는 작성 중에서 확인할 수 있어요.</p>
        </div>
        {view === "board" ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {STAGES.map((stage, index) => (
              <section key={stage} aria-label={stage} className="min-w-0">
                <h3 className="flex items-center justify-between gap-2 border-b border-[#d8dde5] px-2 pb-2 text-base font-bold">
                  {stage}{" "}
                  <span className="rounded-full bg-[#eef2f5] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#475467]">
                    {index === 0 ? letters.length : 0}
                  </span>
                </h3>
                <div className="flex min-h-12 items-center justify-center gap-2 text-xs text-[#667085] sm:gap-3">
                  {index === 0 ? (
                    <>
                      <Link
                        href={ROUTES.coverLetterNew}
                        className="font-medium text-[#20242c] hover:text-primary"
                      >
                        AI 자소서 ↗
                      </Link>
                      <span aria-hidden className="h-4 border-l" />
                      <Link
                        href={ROUTES.coverLetterNew}
                        className="font-medium text-[#20242c] hover:text-primary"
                      >
                        직접 작성
                      </Link>
                    </>
                  ) : (
                    <>
                      <span>합격 0</span>
                      <span aria-hidden className="h-4 border-l" />
                      <span>불합격 0</span>
                    </>
                  )}
                </div>
                {index === 0 && letters.length ? (
                  <DraftList letters={letters} />
                ) : (
                  <div className="flex min-h-40 lg:min-h-44 flex-col items-center justify-center rounded-lg bg-[#f5f6f8] px-3 py-5 text-center">
                    <FileText
                      aria-hidden
                      strokeWidth={1.3}
                      className={cn(
                        "mb-3 size-9 text-[#a0a7b2]",
                        index === 0 && "size-10 text-[#525b68]",
                      )}
                    />
                    {index === 0 && (saved.loading || saved.error) ? (
                      <p className="text-sm text-[#667085]">
                        {saved.loading
                          ? "문서를 불러오는 중입니다…"
                          : "문서 목록을 확인하지 못했어요."}
                      </p>
                    ) : index === 0 ? (
                      <>
                        <p className="text-base font-bold">아직 작성한 자소서가 없어요.</p>
                        <p className="mt-2 text-sm text-[#667085]">첫 자기소개서를 만들어보세요.</p>
                        <Link
                          href={ROUTES.coverLetterNew}
                          className="mt-3 inline-flex min-h-10 items-center gap-2 text-base font-semibold text-primary"
                        >
                          <Plus aria-hidden className="size-5" />
                          새로 작성
                        </Link>
                      </>
                    ) : (
                      <p className="text-sm text-[#667085]">등록된 지원이 없어요.</p>
                    )}
                  </div>
                )}
              </section>
            ))}
          </div>
        ) : letters.length ? (
          <DraftList letters={letters} />
        ) : (
          <div className="rounded-lg bg-[#f5f6f8] p-10 text-center text-sm text-[#667085]">
            표시할 자기소개서가 없습니다.
          </div>
        )}
      </section>
      <footer className="mt-5 flex flex-wrap items-center gap-3 border-t border-[#d8dde5] py-5">
        <BookOpen aria-hidden className="size-6 text-[#525b68]" />
        <p className="font-semibold">내 경험을 자소서로 연결해 보세요</p>
        <p className="text-sm text-[#667085]">
          기록해 둔 경험을 불러오면 작성을 더 쉽게 시작할 수 있어요.
        </p>
        <Link
          href={ROUTES.experiences}
          className="ml-auto inline-flex min-h-10 items-center gap-2 text-sm font-semibold"
        >
          내 경험 관리 <ArrowRight aria-hidden className="size-4" />
        </Link>
      </footer>
    </div>
  );
}

function DraftList({ letters }: { letters: DraftSummary[] }) {
  return (
    <ul className="grid gap-3">
      {letters.map((letter) => (
        <li key={letter.id}>
          <Link
            href={draftHref(letter)}
            className="block rounded-lg border border-[#d8dde5] bg-white p-4 hover:border-primary focus-visible:outline-2 focus-visible:outline-primary"
          >
            <p className="font-semibold break-words">{letter.title}</p>
            <p className="mt-2 text-xs text-[#667085]">
              문항 {letter.itemCount}개 · {new Date(letter.updatedAt).toLocaleDateString("ko-KR")}{" "}
              수정
            </p>
          </Link>
        </li>
      ))}
    </ul>
  );
}
