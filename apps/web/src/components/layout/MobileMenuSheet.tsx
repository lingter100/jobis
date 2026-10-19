"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";

import { AccountSummary } from "@/components/layout/AccountSummary";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { MOBILE_MENU_LINKS } from "@/constants/navigation";
import { openChatPanel } from "@/features/chat/chat-panel-store";

/**
 * 모바일 전체 메뉴(☰). 로그인 상태로 고정해 상단에 계정 정보를 보여준다.
 * (참고 사이트의 로그아웃 상태에서는 이 자리에 가입 버튼이 있다)
 */
export function MobileMenuSheet() {
  const [open, setOpen] = useState(false);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label="전체 메뉴 열기"
        className="flex size-[34px] items-center justify-center"
      >
        <Menu aria-hidden className="size-[25px] text-[#555]" />
      </SheetTrigger>

      <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-full">
        <div className="border-b border-[#ddd] bg-[#fafafa] px-6 pt-14 pb-7">
          <SheetTitle className="sr-only">전체 메뉴</SheetTitle>
          <AccountSummary onNavigate={() => setOpen(false)} />
        </div>

        <nav aria-label="전체 메뉴">
          <ul className="flex flex-col py-3">
            {MOBILE_MENU_LINKS.map((link) => (
              <li key={link.label}>
                <SheetClose asChild>
                  {link.action === "chat" ? (
                    <button
                      type="button"
                      onClick={openChatPanel}
                      className="block w-full px-6 py-[22px] text-left text-lg leading-[22px] font-semibold text-[#333]"
                    >
                      {link.label}
                    </button>
                  ) : (
                    <Link
                      href={link.href}
                      className="block px-6 py-[22px] text-lg leading-[22px] font-semibold text-[#333]"
                    >
                      {link.label}
                    </Link>
                  )}
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
