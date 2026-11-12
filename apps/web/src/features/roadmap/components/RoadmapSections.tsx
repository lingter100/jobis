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
      className="mt-8 flex flex-col border-t border-[#ececea] pt-6"
    >
      <div className="mb-4">
        <h2 id="major-finder-heading" className="mb-1 flex gap-2 text-[15px] font-semibold">
          <span className="text-[#1c1d22]">내 전공</span>
          <span className="text-[#5c5e68]">어디 지원해? 🔍</span>
        </h2>
        <p className="text-[13px] text-[#5c5e68]">
          선택한 전공이 어떤 직무와 연결되는지 알아보세요
        </p>
      </div>
      <form
        role="search"
        onSubmit={(event) => event.preventDefault()}
        className="mb-2 flex h-9 w-full max-w-[520px] items-center justify-between rounded-md border border-[#e2e2de] pl-3"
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
          className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[#8a8c95] disabled:cursor-not-allowed"
        />
        {/* 전공-직무 매칭은 API 연동 시 붙인다. 그전까지는 준비 중으로 비활성화한다. */}
        <button
          type="submit"
          disabled
          className="flex h-full w-[88px] shrink-0 cursor-not-allowed items-center justify-center gap-1 rounded-r-md bg-[#e4e4e0] text-[13px] font-semibold text-[#8a8c95]"
        >
          <Search aria-hidden className="size-4" />
          준비 중
        </button>
      </form>
      <p id="major-finder-status" className="mb-8 text-xs text-[#8a8c95]">
        전공별 직무 찾기는 준비 중이에요
      </p>
    </section>
  );
}

/** 경험노트 — 경험별 강점 키워드 정리 */
export function ExperienceNote() {
  const [open, setOpen] = useState(true);

  return (
    <section aria-labelledby="experience-note-heading" className="border-t border-[#ececea] pt-4">
      <div className="mb-2 flex h-10 items-center justify-between">
        <h2 id="experience-note-heading" className="text-[15px] font-semibold text-[#1c1d22]">
          경험노트
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled
            className="flex cursor-not-allowed items-center gap-1 text-[13px] font-medium text-[#b5b6bb]"
          >
            <CircleHelp aria-hidden className="size-4" />왜 지금 해야할까?
            <span className="rounded-full border border-[#ececea] px-1.5 text-xs font-normal text-[#8a8c95]">
              준비 중
            </span>
          </button>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "경험노트 접기" : "경험노트 펼치기"}
            onClick={() => setOpen((prev) => !prev)}
            className="flex size-8 items-center justify-center rounded-[5px] hover:bg-[#f4f4f2]"
          >
            <ChevronUp
              aria-hidden
              className={cn("size-4 text-[#8a8c95] transition-transform", !open && "rotate-180")}
            />
          </button>
        </div>
      </div>
      {open && (
        <div className="rounded-md border border-[#ececea] px-4 py-4">
          <div className="flex gap-[15px] border-b border-[#ececea] pb-2.5 pl-4 text-[13px] font-semibold text-[#5c5e68] md:pl-[57px]">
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
                  <span className="h-3 w-[120px] rounded bg-[#ececea] md:w-[200px]" />
                  <span className="h-3 w-16 rounded bg-[#f1f1ee]" />
                  <span className="h-3 w-16 rounded bg-[#f1f1ee]" />
                </div>
              ))}
            </div>
            {/* 경험노트 작성 기능이 생기기 전까지 준비 중으로 비활성화한다. */}
            <button
              type="button"
              disabled
              className="absolute top-1/2 left-1/2 flex h-8 -translate-x-1/2 -translate-y-1/2 cursor-not-allowed items-center gap-1 rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#8a8c95]"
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
    <section aria-labelledby="company-note-heading" className="mt-8 border-t border-[#ececea] pt-4">
      <h2
        id="company-note-heading"
        className="mb-2 flex h-10 items-center text-[15px] font-semibold text-[#1c1d22]"
      >
        기업노트
      </h2>
      <div className="relative overflow-hidden rounded-md border border-[#ececea] bg-white p-5">
        <div aria-hidden className="flex flex-col gap-4 opacity-40 blur-[2px]">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-4">
              <span className="size-12 rounded-md bg-[#f6f6f4]" />
              <div className="flex flex-1 flex-col gap-2">
                <span className="h-3 w-1/3 rounded bg-[#ececea]" />
                <span className="h-3 w-2/3 rounded bg-[#f1f1ee]" />
              </div>
            </div>
          ))}
        </div>
        <p className="absolute inset-0 flex items-center justify-center text-[13px] font-semibold text-[#5c5e68]">
          기업노트는 준비 중이에요
        </p>
      </div>
    </section>
  );
}
