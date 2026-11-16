"use client";

import { ChevronDown } from "lucide-react";
import { Popover } from "radix-ui";

import { cn } from "@/lib/utils";

type PostingFilterMenuProps = {
  /** 묶음 이름 (예: 직무). 아무것도 고르지 않으면 "직무 전체"로 보인다. */
  label: string;
  options: readonly string[];
  selected: string[];
  onChange: (next: string[]) => void;
};

/** 여러 값을 고르는 공고 필터. 단추에는 고른 값을 줄여 보이고, 누르면 체크 목록이 열린다. */
export function PostingFilterMenu({ label, options, selected, onChange }: PostingFilterMenuProps) {
  const summary =
    selected.length === 0
      ? `${label} 전체`
      : selected.length === 1
        ? selected[0]
        : `${selected[0]} 외 ${selected.length - 1}`;
  // 고른 순서가 아니라 목록 순서로 돌려준다. 같은 조건이 같은 주소가 된다.
  const toggle = (option: string) =>
    onChange(
      options.filter((value) =>
        value === option ? !selected.includes(option) : selected.includes(value),
      ),
    );

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={`${label} 필터: ${selected.length ? selected.join(", ") : "전체"}`}
        className={cn(
          "inline-flex h-7 cursor-pointer items-center gap-1 rounded-[5px] px-1.5 text-[13px] text-[#5c5e68] outline-none hover:bg-[#f4f4f2] focus-visible:outline-2 data-[state=open]:bg-[#f4f4f2]",
          selected.length > 0 && "font-semibold text-[#1c1d22]",
        )}
      >
        {summary}
        <ChevronDown aria-hidden className="size-3.5 text-[#8a8c95]" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          className="z-50 max-h-[min(460px,var(--radix-popover-content-available-height))] w-48 overflow-auto rounded-md border border-[#e2e2de] bg-white p-1 text-[13px] text-[#1c1d22] shadow-[0_8px_24px_rgba(28,29,34,0.12)]"
        >
          <ul aria-label={`${label} 선택`}>
            {options.map((option) => (
              <li key={option}>
                <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-[5px] px-2 hover:bg-[#f4f4f2]">
                  <input
                    type="checkbox"
                    checked={selected.includes(option)}
                    onChange={() => toggle(option)}
                    className="size-3.5 accent-[#1c1d22]"
                  />
                  {option}
                </label>
              </li>
            ))}
          </ul>
          {selected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="mt-1 w-full rounded-[5px] border-t border-[#f0f0ee] px-2 py-1.5 text-left text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
            >
              선택 해제
            </button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
