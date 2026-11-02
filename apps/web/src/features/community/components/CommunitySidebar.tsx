"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Heart } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import type { CommunityPopularPost } from "@/features/community/types";

/** PC 오른쪽: 내 닉네임 + 글쓰기(비로그인은 로그인 안내), 지금 인기 있는 글 */
export function CommunitySidebar() {
  const { status, user } = useAuth();
  const [popular, setPopular] = useState<CommunityPopularPost[] | null>(null);
  const [failed, setFailed] = useState(false);
  const signedIn = status === "authenticated" && user !== null;

  // 차단 필터가 로그인 여부에 따라 달라지므로 인증 확인 뒤에 불러온다.
  useEffect(() => {
    if (status === "loading") return;
    let active = true;
    communityApi.getPopular().then(
      (response) => {
        if (!active) return;
        setPopular(response.items);
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [status]);

  return (
    <aside className="hidden lg:sticky lg:top-[60px] lg:flex lg:flex-col lg:gap-4 lg:self-start">
      <section className="flex flex-col gap-2.5 rounded-xl border border-[#e1e7ed] bg-white p-4">
        {status === "loading" ? (
          <div
            aria-label="로그인 상태 확인 중"
            className="h-[78px] animate-pulse rounded bg-[#f5f5f5]"
          />
        ) : signedIn ? (
          <>
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-9 shrink-0 rounded-full border border-[#e5e5e5] bg-gradient-to-br from-[#fde7ea] to-[#fff4f4]"
              />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[#222]">
                {user.nickname}
              </span>
            </div>
            <Link
              href={ROUTES.communityWrite}
              className="flex min-h-11 w-full items-center justify-center rounded-lg border border-primary/40 bg-accent text-[13px] text-primary hover:bg-primary/10"
            >
              글쓰기
            </Link>
            <Link
              href={ROUTES.communityBlocks}
              className="self-center text-[13px] text-[#777] hover:text-[#333]"
            >
              차단한 사용자 관리
            </Link>
          </>
        ) : (
          <>
            <p className="text-sm text-[#555]">로그인하고 이야기를 나눠 보세요.</p>
            <Link
              href={ROUTES.auth}
              className="flex min-h-11 w-full items-center justify-center rounded-lg border border-primary/40 bg-accent text-[13px] text-primary hover:bg-primary/10"
            >
              로그인
            </Link>
          </>
        )}
      </section>

      <section className="rounded-xl border border-[#e1e7ed] bg-white px-4 pt-4 pb-5">
        <h2 className="text-base font-semibold text-[#344054]">지금 인기 있는 글</h2>
        {failed ? (
          <p className="mt-3 text-sm text-[#999]">인기 글을 불러오지 못했어요.</p>
        ) : popular === null ? (
          <div aria-label="인기 글 불러오는 중" className="mt-3 flex flex-col gap-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-10 animate-pulse rounded bg-[#f5f5f5]" />
            ))}
          </div>
        ) : popular.length === 0 ? (
          <p className="mt-3 text-sm text-[#999]">최근 48시간 동안 올라온 글이 없어요.</p>
        ) : (
          <ul className="mt-1 [&>li+li]:border-t [&>li+li]:border-[#eee]">
            {popular.map((post) => (
              <li key={post.id}>
                {/* 비로그인은 제목·가명만 보고, 선택하면 로그인 화면으로 이동한다. */}
                <Link
                  href={signedIn ? ROUTES.communityView(post.id) : ROUTES.auth}
                  className="-mx-4 block px-4 pt-3.5 pb-3 hover:bg-[#fafafa]"
                >
                  <h3 className="line-clamp-2 text-sm break-keep text-[#222]">
                    {post.type === "POLL" && (
                      <>
                        <span className="text-primary">투표</span> ·{" "}
                      </>
                    )}
                    {post.title}
                  </h3>
                  <span className="mt-1.5 flex items-center gap-1.5 text-sm text-[#777]">
                    <span className="min-w-0 truncate">{post.author.nickname}</span>
                    <span aria-hidden className="size-0.5 shrink-0 rounded-full bg-[#ccc]" />
                    <span className="flex shrink-0 items-center gap-1">
                      <Heart aria-label="좋아요" className="size-3.5 fill-[#ccc] text-[#ccc]" />
                      {post.likeCount.toLocaleString("ko-KR")}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </aside>
  );
}
