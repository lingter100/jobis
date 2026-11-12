"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { cn } from "@/lib/utils";

export function FavoriteButton({
  postingId,
  compact = false,
  className,
}: {
  postingId: string;
  compact?: boolean;
  className?: string;
}) {
  const favorites = useFavorites();
  const selected = favorites.ids.has(postingId);
  const pending = favorites.pending.has(postingId);
  const classes = cn(
    "inline-flex min-h-8 items-center justify-center gap-1 rounded-md border border-[#d8d8d4] bg-white p-2 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f6f6f4] disabled:opacity-50",
    className,
  );
  if (favorites.authStatus === "guest") {
    return (
      <Link
        href={ROUTES.auth}
        aria-label="로그인하고 즐겨찾기"
        title="로그인하고 즐겨찾기"
        className={classes}
      >
        <Star aria-hidden className="size-4" />
        {!compact && "즐겨찾기"}
      </Link>
    );
  }
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label={selected ? "즐겨찾기 해제" : "즐겨찾기"}
        aria-pressed={selected}
        aria-busy={pending}
        disabled={
          favorites.authStatus !== "authenticated" || favorites.status !== "ready" || pending
        }
        onClick={() => void favorites.toggle(postingId)}
        className={classes}
        title={pending ? "저장 중" : selected ? "즐겨찾기 해제" : "즐겨찾기"}
      >
        <Star aria-hidden className={cn("size-4", selected && "fill-[#f5c242] text-[#d4a213]")} />
        {!compact && (pending ? "저장 중…" : selected ? "즐겨찾기 해제" : "즐겨찾기")}
      </button>
    </span>
  );
}
