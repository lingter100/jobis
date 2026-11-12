"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import type { CommunityPopularPost } from "@/features/community/types";

/** PC 오른쪽: 내 프로필과 차단 관리(비로그인은 로그인 안내), 지금 인기 있는 글 */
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
              href={ROUTES.communityBlocks}
              className="flex min-h-9 items-center justify-between gap-2 border-t border-[#f0f0ee] pt-2 text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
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

      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#f0f0ee] pb-2">
          <h2 className="text-[13px] font-semibold text-[#5c5e68]">지금 인기 있는 글</h2>
          <span className="text-xs text-[#8a8c95]">최근 48시간</span>
        </div>
        {failed ? (
          <p className="mt-3 text-sm text-[#8a8c95]">인기 글을 불러오지 못했어요.</p>
        ) : popular === null ? (
          <div aria-label="인기 글 불러오는 중" className="mt-3 flex flex-col gap-3">
            {[0, 1, 2].map((key) => (
              <div key={key} className="h-10 animate-pulse rounded bg-[#f6f6f4]" />
            ))}
          </div>
        ) : popular.length === 0 ? (
          <p className="mt-3 text-sm text-[#8a8c95]">최근 48시간 동안 올라온 글이 없어요.</p>
        ) : (
          <ol className="divide-y divide-[#f0f0ee]">
            {popular.map((post, index) => (
              <li key={post.id}>
                {/* 비로그인은 제목·가명만 보고, 선택하면 로그인 화면으로 이동한다. */}
                <Link
                  href={signedIn ? ROUTES.communityView(post.id) : ROUTES.auth}
                  className="flex items-start gap-3 py-2.5 hover:text-[#0e7596]"
                >
                  <span
                    aria-hidden
                    className="shrink-0 text-[13px] font-semibold text-[#8a8c95] tabular-nums"
                  >
                    {index + 1}
                  </span>
                  <h3 className="line-clamp-2 text-[13px] break-keep text-[#1c1d22]">
                    {post.type === "POLL" && (
                      <>
                        <span className="text-primary">투표</span> ·{" "}
                      </>
                    )}
                    {post.title}
                  </h3>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </aside>
  );
}
