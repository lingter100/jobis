"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import {
  MOCK_NOTIFICATIONS,
  type NotificationItem,
} from "@/features/notification/mocks/notifications";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const CATEGORY_STYLES: Record<NotificationItem["category"], string> = {
  "맞춤 공고": "bg-primary",
  "관심 기업": "bg-navy",
  자소서: "bg-[#2f9e8f]",
};

/** PC 헤더 알림(🔔): 누르면 아래로 알림 목록 창이 열린다. */
export function NotificationMenu() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // 창 바깥을 누르거나 Esc를 누르면 닫는다.
  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="알림"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        className="relative flex size-8 items-center justify-center"
      >
        <Bell aria-hidden className="size-6 text-[#777]" strokeWidth={1.75} />
        {MOCK_NOTIFICATIONS.length > 0 && (
          <span aria-hidden className="absolute top-0.5 right-1 size-2 rounded-full bg-primary" />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="알림"
          className="absolute top-full right-[-60px] mt-3 flex h-[348px] w-[360px] flex-col overflow-hidden rounded-lg border border-[#ddd] bg-white shadow-[0_4px_8px_rgba(0,0,0,0.12)]"
        >
          <p className="flex h-[52px] shrink-0 items-center justify-center border-b border-[#ddd] font-semibold text-[#222]">
            알림
          </p>
          <ul className="flex-1 overflow-y-auto bg-[#f5f5f5]">
            {MOCK_NOTIFICATIONS.map((item) => (
              <li key={item.id}>
                <Link
                  href={ROUTES.comingSoon}
                  onClick={() => setOpen(false)}
                  className="flex flex-col border-b border-[#eee] bg-white px-4 py-3 hover:bg-[#fafafa]"
                >
                  <span
                    className={cn(
                      "w-fit rounded px-2 py-0.5 text-xs leading-[15px] text-white",
                      CATEGORY_STYLES[item.category],
                    )}
                  >
                    {item.category}
                  </span>
                  <span className="my-1 text-sm text-[#333]">{item.message}</span>
                  <span className="text-xs text-[#555]">
                    {item.detail}
                    <span aria-hidden className="mx-1.5 text-[#ccc]">
                      |
                    </span>
                    <time dateTime={item.createdAt} className="text-[#777]">
                      {formatDateTime(item.createdAt)}
                    </time>
                  </span>
                </Link>
              </li>
            ))}
            {MOCK_NOTIFICATIONS.length === 0 && (
              <li className="py-20 text-center text-sm text-[#999]">새로운 알림이 없어요.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
