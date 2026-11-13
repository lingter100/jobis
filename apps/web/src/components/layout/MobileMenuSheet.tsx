"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";

import { AccountSummary } from "@/components/layout/AccountSummary";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { MOBILE_MENU_LINKS } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";

/** 모바일 전체 메뉴(☰) */
export function MobileMenuSheet() {
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const { status, user, logout } = useAuth();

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
          {status === "authenticated" && user ? (
            <>
              <AccountSummary member={user} onNavigate={() => setOpen(false)} />
              {/* 관리자 계정은 사용자 계정 기능을 쓰지 않으므로 내 계정 링크를 숨긴다 (ADR-0090). */}
              {user.role !== "ADMIN" && (
                <SheetClose asChild>
                  <Link
                    href={ROUTES.account}
                    className="mt-4 block text-sm font-semibold text-primary underline underline-offset-4"
                  >
                    내 계정
                  </Link>
                </SheetClose>
              )}
              {user.role === "ADMIN" && (
                <SheetClose asChild>
                  <Link
                    href={ROUTES.admin}
                    className="mt-4 block text-sm font-semibold text-primary underline underline-offset-4"
                  >
                    관리자 화면
                  </Link>
                </SheetClose>
              )}
              <button
                type="button"
                disabled={loggingOut}
                onClick={async () => {
                  setLogoutError("");
                  setLoggingOut(true);
                  try {
                    await logout();
                    setOpen(false);
                  } catch {
                    setLogoutError("로그아웃하지 못했습니다. 다시 시도해 주세요.");
                  } finally {
                    setLoggingOut(false);
                  }
                }}
                className="mt-4 text-sm font-medium text-[#666] underline underline-offset-4 disabled:opacity-50"
              >
                {loggingOut ? "로그아웃 중..." : "로그아웃"}
              </button>
              {logoutError && (
                <p className="mt-2 text-sm text-red-700" role="alert">
                  {logoutError}
                </p>
              )}
            </>
          ) : status === "loading" ? (
            <div
              className="h-20 animate-pulse rounded-xl bg-[#eee]"
              aria-label="로그인 상태 확인 중"
            />
          ) : (
            <div>
              <p className="text-lg font-semibold text-navy">잡이스에 로그인하세요</p>
              <p className="mt-1 text-sm text-[#777]">
                지원 자료와 진행 상태를 안전하게 이어서 관리할 수 있습니다.
              </p>
              <SheetClose asChild>
                <Link
                  href={ROUTES.auth}
                  className="mt-4 inline-flex rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-white"
                >
                  회원가입/로그인
                </Link>
              </SheetClose>
            </div>
          )}
        </div>

        <nav aria-label="전체 메뉴">
          <ul className="flex flex-col py-3">
            {MOBILE_MENU_LINKS.map((link) => (
              <li key={link.label}>
                <SheetClose asChild>
                  <Link
                    href={link.href}
                    className="block px-6 py-[22px] text-lg leading-[22px] font-semibold text-[#333]"
                  >
                    {link.label}
                  </Link>
                </SheetClose>
              </li>
            ))}
          </ul>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
