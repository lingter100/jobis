"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, CircleUserRound, MessageSquareMore } from "lucide-react";

import { AccountSummary } from "@/components/layout/AccountSummary";
import { PROFILE_MENU_GROUPS } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";

/** PC 헤더 오른쪽 (로그인 상태): 프로필 메뉴 · 알림 · 채팅 */
export function PcAccountActions() {
  const [open, setOpen] = useState(false);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // 메뉴 바깥을 누르거나 Esc를 누르면 닫는다.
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

  const close = () => setOpen(false);

  return (
    <div className="flex shrink-0 items-center gap-4">
      <div ref={containerRef} className="relative">
        <button
          type="button"
          aria-label="내 계정 메뉴"
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => setOpen(!open)}
          className="flex size-8 items-center justify-center"
        >
          <CircleUserRound aria-hidden className="size-6 text-[#777]" strokeWidth={1.75} />
        </button>

        {open && (
          <div className="absolute top-full right-[-120px] mt-3 w-[300px] rounded-lg border border-[#ddd] bg-white py-5 shadow-[0_4px_8px_rgba(0,0,0,0.12)]">
            <div className="px-4 pb-5">
              <AccountSummary onNavigate={close} />
            </div>
            {PROFILE_MENU_GROUPS.map((group, index) => (
              <ul key={index} className="border-t border-[#ddd] py-2">
                {group.map((link) => (
                  <li key={link.label}>
                    {link.action === "inquiry" ? (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          setInquiryOpen(true);
                        }}
                        className="block w-full px-4 py-2.5 text-left text-base text-[#333] hover:bg-ivory"
                      >
                        {link.label}
                      </button>
                    ) : (
                      <Link
                        href={link.href}
                        onClick={close}
                        className="block px-4 py-2.5 text-base text-[#333] hover:bg-ivory"
                      >
                        {link.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            ))}
          </div>
        )}
        {/* 메뉴가 닫혀도 문의 창은 남아 있도록 메뉴 바깥에 둔다. */}
        <InquiryDialog open={inquiryOpen} onOpenChange={setInquiryOpen} />
      </div>

      <Link
        href={ROUTES.comingSoon}
        aria-label="알림"
        className="relative flex size-8 items-center justify-center"
      >
        <Bell aria-hidden className="size-6 text-[#777]" strokeWidth={1.75} />
        <span aria-hidden className="absolute top-0.5 right-1 size-2 rounded-full bg-primary" />
      </Link>
      <Link
        href={ROUTES.comingSoon}
        aria-label="채팅"
        className="flex size-8 items-center justify-center"
      >
        <MessageSquareMore aria-hidden className="size-6 text-[#777]" strokeWidth={1.75} />
      </Link>
    </div>
  );
}
