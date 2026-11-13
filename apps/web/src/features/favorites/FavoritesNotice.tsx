"use client";

import Link from "next/link";
import { ROUTES } from "@/constants/routes";
import { useFavorites } from "@/features/favorites/FavoritesProvider";

export function FavoritesNotice() {
  const state = useFavorites();
  if (state.authStatus === "guest") return null;
  if (state.authStatus === "unavailable" || state.error)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 bg-[#fbeeea] px-5 py-2 text-[13px] text-[#b0452f]"
      >
        <span>{state.error || "로그인 상태를 확인하지 못했습니다."}</span>
        <button
          className="font-semibold underline underline-offset-[3px]"
          onClick={() => void state.refresh()}
        >
          즐겨찾기 새로고침
        </button>
        <Link href={ROUTES.auth} className="font-semibold underline underline-offset-[3px]">
          로그인 확인
        </Link>
      </div>
    );
  if (state.authStatus === "loading" || state.status === "loading")
    return (
      <p role="status" className="px-5 py-2 text-[13px] text-[#8a8c95]">
        즐겨찾기 상태를 확인하는 중입니다…
      </p>
    );
  return null;
}
