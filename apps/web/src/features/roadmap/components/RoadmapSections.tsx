"use client";

import { useState } from "react";
import { ChevronUp, CircleHelp, ClipboardList, Search } from "lucide-react";

import { cn } from "@/lib/utils";

/** 내 전공 어디 지원해? — 전공명으로 연결 직무 찾기 */
export function MajorJobFinder() {
  const [major, setMajor] = useState("");

  return (
    <section
      aria-labelledby="major-finder-heading"
      className="mt-16 flex flex-col items-center md:mt-[104px]"
    >
      <div className="mb-6 text-center">
        <h2
          id="major-finder-heading"
          className="mb-1 flex justify-center gap-2 text-xl font-bold md:text-2xl"
        >
          <span className="text-[#333]">내 전공</span>
          <span className="text-[#555]">어디 지원해? 🔍</span>
        </h2>
        <p className="text-sm text-[#777] md:text-base">
          선택한 전공이 어떤 직무와 연결되는지 알아보세요
        </p>
      </div>
      <form
        role="search"
        onSubmit={(event) => event.preventDefault()}
        className="mb-2 flex h-12 w-full items-center justify-between rounded border border-[#ddd] pr-2 pl-4 shadow-sm hover:shadow-md"
      >
        <label htmlFor="major" className="sr-only">
          전공명
        </label>
        <input
          id="major"
          value={major}
          onChange={(event) => setMajor(event.target.value)}
          placeholder="전공명 입력"
          disabled
          aria-describedby="major-finder-status"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[#999] disabled:cursor-not-allowed"
        />
        {/* 전공-직무 매칭은 API 연동 시 붙인다. 그전까지는 준비 중으로 비활성화한다. */}
        <button
          type="submit"
          disabled
          className="flex h-9 w-[104px] shrink-0 cursor-not-allowed items-center justify-center gap-1 rounded bg-[#ccc] text-sm text-white"
        >
          <Search aria-hidden className="size-5" />
          준비 중
        </button>
      </form>
      <p id="major-finder-status" className="mb-16 text-sm text-[#999]">
        전공별 직무 찾기는 준비 중이에요
      </p>
    </section>
  );
}

/** 경험노트 — 경험별 강점 키워드 정리 */
export function ExperienceNote() {
  const [open, setOpen] = useState(true);

  return (
    <section aria-labelledby="experience-note-heading">
      <div className="mb-3 flex h-14 items-center justify-between">
        <h2 id="experience-note-heading" className="text-2xl font-bold text-[#333]">
          경험노트
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled
            className="flex cursor-not-allowed items-center gap-1 text-sm font-semibold text-[#bbb]"
          >
            <CircleHelp aria-hidden className="size-4" />왜 지금 해야할까?
            <span className="rounded border border-[#eee] px-1.5 text-xs font-normal text-[#999]">
              준비 중
            </span>
          </button>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "경험노트 접기" : "경험노트 펼치기"}
            onClick={() => setOpen((prev) => !prev)}
            className="flex size-14 items-center justify-center rounded hover:bg-[#f8f8f8]"
          >
            <ChevronUp
              aria-hidden
              className={cn("size-8 text-[#999] transition-transform", !open && "rotate-180")}
            />
          </button>
        </div>
      </div>
      {open && (
        <div className="rounded-xl border border-[#ddd] px-4 py-6">
          <div className="flex gap-[15px] border-b border-[#eee] pb-3 pl-4 text-[15px] font-semibold text-[#555] md:pl-[57px]">
            <span className="w-[120px] md:w-[240px]">경험</span>
            <span>강점 키워드</span>
          </div>
          <div className="relative my-1 h-[94px]">
            {/* 작성 예시 미리보기 (흐리게) */}
            <div
              aria-hidden
              className="flex flex-col gap-3 pt-5 pl-4 opacity-40 blur-[2px] md:pl-[57px]"
            >
              {[0, 1].map((row) => (
                <div key={row} className="flex gap-[15px]">
                  <span className="h-3 w-[120px] rounded bg-[#ddd] md:w-[200px]" />
                  <span className="h-3 w-16 rounded bg-accent" />
                  <span className="h-3 w-16 rounded bg-accent" />
                </div>
              ))}
            </div>
            {/* 경험노트 작성 기능이 생기기 전까지 준비 중으로 비활성화한다. */}
            <button
              type="button"
              disabled
              className="absolute top-1/2 left-1/2 flex h-8 -translate-x-1/2 -translate-y-1/2 cursor-not-allowed items-center gap-1 rounded border border-[#ddd] bg-white px-3 text-[13px] text-[#999]"
            >
              <ClipboardList aria-hidden className="size-4" />
              경험 정리하기 · 준비 중
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

/** 기업노트 — 준비 중 단계 미리보기 */
export function CompanyNote() {
  return (
    <section aria-labelledby="company-note-heading" className="relative mt-10 pb-[120px]">
      <h2
        id="company-note-heading"
        className="mb-3 flex h-14 items-center text-2xl font-bold text-[#333]"
      >
        기업노트
      </h2>
      <div className="relative overflow-hidden rounded-xl border border-[#ddd] bg-white p-6">
        <div aria-hidden className="flex flex-col gap-4 opacity-40 blur-[2px]">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-4">
              <span className="size-12 rounded-md bg-ivory" />
              <div className="flex flex-1 flex-col gap-2">
                <span className="h-3 w-1/3 rounded bg-[#ddd]" />
                <span className="h-3 w-2/3 rounded bg-[#eee]" />
              </div>
            </div>
          ))}
        </div>
        <p className="absolute inset-0 flex items-center justify-center text-sm font-semibold text-[#555]">
          기업노트는 준비 중이에요
        </p>
      </div>
      <div
        aria-hidden
        className="absolute inset-x-[-100vw] bottom-0 -z-10 h-[400px] bg-gradient-to-b from-white to-accent/60"
      />
    </section>
  );
}
