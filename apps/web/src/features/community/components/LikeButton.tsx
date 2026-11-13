"use client";

import { useState } from "react";
import Link from "next/link";
import { Heart } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { communityApi } from "@/features/community/api";
import type { CommunityLikeState } from "@/features/community/types";
import { cn } from "@/lib/utils";

type LikeButtonProps = {
  postId: number;
  liked: boolean;
  likeCount: number;
  /** 비로그인은 누르면 로그인 화면으로 이동한다. */
  signedIn: boolean;
  onChange: (state: CommunityLikeState) => void;
  className?: string;
};

/** 좋아요·취소. 서버 응답의 수로 갱신하며 요청 중에는 다시 누를 수 없다. */
export function LikeButton({
  postId,
  liked,
  likeCount,
  signedIn,
  onChange,
  className,
}: LikeButtonProps) {
  const [pending, setPending] = useState(false);
  const content = (
    <>
      <Heart
        aria-hidden
        className={cn(
          "size-5",
          liked ? "fill-[#b0452f] text-[#b0452f]" : "fill-[#ccc] text-[#c4c5c9]",
        )}
      />
      <span className="sr-only">좋아요</span>
      {likeCount.toLocaleString("ko-KR")}
    </>
  );
  const baseClass = cn("flex h-9 items-center gap-1.5 px-2", className);

  if (!signedIn) {
    return (
      <Link href={ROUTES.auth} className={baseClass}>
        {content}
      </Link>
    );
  }

  async function toggle() {
    if (pending) return;
    setPending(true);
    try {
      onChange(await communityApi.setLiked(postId, !liked));
    } catch {
      // 실패하면 화면 상태를 바꾸지 않는다. 다시 누를 수 있다.
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      aria-pressed={liked}
      onClick={toggle}
      disabled={pending}
      className={cn(
        baseClass,
        "active:scale-95 disabled:opacity-60 motion-reduce:active:scale-100",
      )}
    >
      {content}
    </button>
  );
}
