"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleUserRound } from "lucide-react";

import { AccountSummary } from "@/components/layout/AccountSummary";
import { PROFILE_MENU_GROUPS } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { NotificationMenu } from "@/features/notification/components/NotificationMenu";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import type { AuthUser } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

/** PC 헤더 오른쪽 (로그인 상태): 프로필 메뉴 · 알림 */
export function PcAccountActions({ member }: { member: AuthUser }) {
  const [open, setOpen] = useState(false);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const { logout } = useAuth();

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
              <AccountSummary member={member} onNavigate={close} />
            </div>
            {/* 관리자 진입 링크는 관리자 계정에만 보인다. 권한 검사는 API가 한다. */}
            {member.role === "ADMIN" && (
              <ul className="border-t border-[#ddd] py-2">
                <li>
                  <Link
                    href={ROUTES.admin}
                    onClick={close}
                    className="block px-4 py-2.5 text-base font-semibold text-primary hover:bg-ivory"
                  >
                    관리자 화면
                  </Link>
                </li>
              </ul>
            )}
            {/* 관리자 계정은 사용자 계정 기능을 쓰지 않으므로 첫 묶음(내 계정·이력)을 비우고 로그아웃만 남긴다 (ADR-0086). */}
            {PROFILE_MENU_GROUPS.map((links, index) => {
              const group = member.role === "ADMIN" && index === 0 ? [] : links;
              return (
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
                  {index === 0 && (
                    <li>
                      <button
                        type="button"
                        disabled={loggingOut}
                        onClick={async () => {
                          setLogoutError("");
                          setLoggingOut(true);
                          try {
                            await logout();
                            close();
                          } catch {
                            setLogoutError("로그아웃하지 못했습니다. 다시 시도해 주세요.");
                          } finally {
                            setLoggingOut(false);
                          }
                        }}
                        className="block w-full px-4 py-2.5 text-left text-base text-[#333] hover:bg-ivory disabled:opacity-50"
                      >
                        {loggingOut ? "로그아웃 중..." : "로그아웃"}
                      </button>
                    </li>
                  )}
                </ul>
              );
            })}
            {logoutError && (
              <p className="px-4 pt-2 text-sm text-red-700" role="alert">
                {logoutError}
              </p>
            )}
          </div>
        )}
        {/* 메뉴가 닫혀도 문의 창은 남아 있도록 메뉴 바깥에 둔다. */}
        <InquiryDialog open={inquiryOpen} onOpenChange={setInquiryOpen} />
      </div>

      <NotificationMenu />
    </div>
  );
}
