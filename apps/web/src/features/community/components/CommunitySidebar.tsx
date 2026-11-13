"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  PopularPostList,
  PopularPostsCard,
  usePopularPostsContext,
} from "@/features/community/components/PopularPosts";

/** PC 오른쪽: 내 프로필과 차단 관리(비로그인은 로그인 안내), 지금 인기 있는 글. 인기글은 피드 화면의 PopularPostsProvider에서 받는다. */
export function CommunitySidebar() {
  const { status, user } = useAuth();
  const popular = usePopularPostsContext();
  const signedIn = status === "authenticated" && user !== null;

  return (
    <aside className="hidden lg:sticky lg:top-[60px] lg:flex lg:flex-col lg:gap-5 lg:self-start">
      <section className="flex flex-col gap-2.5 border-b border-[#ececea] pb-4">
        {status === "loading" ? (
          <div
            aria-label="로그인 상태 확인 중"
            className="h-[78px] animate-pulse rounded bg-[#f6f6f4]"
          />
        ) : signedIn ? (
          <>
            <Link
              href={ROUTES.account}
              className="flex items-center gap-3 rounded-md hover:text-[#0e7596]"
            >
              <span
                aria-hidden
                className="grid size-9 shrink-0 place-items-center rounded-full bg-[#f1f1ee] text-[13px] font-semibold text-[#1c1d22]"
              >
                {Array.from(user.nickname)[0]}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">{user.nickname}</span>
                <span className="block text-xs text-[#8a8c95]">내 프로필</span>
              </span>
            </Link>
            <Link
              href={ROUTES.communityActivity}
              className="mt-2 flex min-h-9 items-center justify-between gap-2 border-t border-[#ececea] pt-2 text-sm hover:text-primary"
            >
              내 활동 <ChevronRight aria-hidden className="size-4" />
            </Link>
            <Link
              href={ROUTES.communityBlocks}
              className="flex min-h-11 items-center justify-between gap-2 border-t border-[#dce2e8] pt-2 text-sm hover:text-primary"
            >
              차단한 사용자 관리 <ChevronRight aria-hidden className="size-4" />
            </Link>
          </>
        ) : (
          <>
            <p className="text-[13px] text-[#5c5e68]">로그인하고 이야기를 나눠 보세요.</p>
            <Link
              href={ROUTES.auth}
              className="flex h-9 w-full items-center justify-center rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
            >
              로그인
            </Link>
          </>
        )}
      </section>

      <PopularPostsCard title="지금 인기 있는 글">
        <PopularPostList popular={popular} signedIn={signedIn} />
      </PopularPostsCard>
    </aside>
  );
}
