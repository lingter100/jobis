"use client";

import { useState } from "react";
import { ChevronDown, Pencil } from "lucide-react";

import { PASS_COACH_SUGGEST_FIELDS } from "@/features/pass-coach/constants";
import { cn } from "@/lib/utils";

/** 오른쪽 아래 고정 "맞춤 코치 제안 받기" 패널. 접고 펼 수 있다. 제안 기능 연동 전에는 입력만 보여준다. */
export function CoachSuggestPanel() {
  const [open, setOpen] = useState(true);

  return (
    <aside
      aria-label="맞춤 코치 제안 받기"
      className="fixed right-4 bottom-4 z-40 hidden w-[232px] overflow-hidden rounded-lg border border-primary bg-white shadow-lg md:right-6 md:bottom-6 md:block"
    >
      <div className="px-3 py-4">
        <div className={cn("flex items-center justify-between pl-1", open && "mb-3")}>
          <h2 className="text-sm font-bold text-[#333]">📩 맞춤 코치 제안 받기</h2>
          <button
            type="button"
            aria-expanded={open}
            aria-label={open ? "접기" : "펼치기"}
            onClick={() => setOpen((prev) => !prev)}
            className="rounded p-1 hover:bg-[#f5f5f5]"
          >
            <ChevronDown
              aria-hidden
              className={cn("size-4 text-[#777] transition-transform", open && "rotate-180")}
            />
          </button>
        </div>
        {open && (
          <ul className="flex flex-col items-start gap-1">
            {PASS_COACH_SUGGEST_FIELDS.map((field) => (
              <li key={field}>
                <button
                  type="button"
                  className="flex items-center gap-1 rounded-full border border-[#e5e5e5] bg-white px-3 py-1.5 text-xs text-[#777] shadow-sm hover:bg-[#fafafa]"
                >
                  {field}
                  <Pencil aria-hidden className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open && (
        <button
          type="button"
          className="w-full bg-primary py-2 text-sm text-white hover:bg-primary/90"
        >
          제안 받기
        </button>
      )}
    </aside>
  );
}
