"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import type { CommunityPopularPost } from "@/features/community/types";
import { cn } from "@/lib/utils";

/** items가 null이면 불러오는 중이다. */
export type PopularPostsState = { items: CommunityPopularPost[] | null; failed: boolean };

type Loaded = { key: string; items: CommunityPopularPost[] | null; failed: boolean };

/**
 * 지금 인기 있는 글(GET /community/posts/popular). topicId를 주면 그 주제의 인기글이다. 차단 필터가 로그인 여부에 따라
 * 달라지므로 인증 확인 뒤에 불러온다. 주제가 바뀌면 이전 결과를 쓰지 않는다.
 */
export function usePopularPosts(topicId?: number): PopularPostsState {
  const { status } = useAuth();
  const key = `${status}:${topicId ?? "all"}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (status === "loading") return;
    let active = true;
    communityApi.getPopular(topicId).then(
      (response) => {
        if (active) setLoaded({ key, items: response.items, failed: false });
      },
      () => {
        if (active) setLoaded({ key, items: null, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [status, topicId, key]);

  return loaded?.key === key
    ? { items: loaded.items, failed: loaded.failed }
    : { items: null, failed: false };
}

const PopularPostsContext = createContext<PopularPostsState | null>(null);

/** 커뮤니티 피드 화면에서 PC 사이드바와 모바일 영역이 인기글을 한 번만 불러와 함께 쓴다. */
export function PopularPostsProvider({ children }: { children: ReactNode }) {
  const popular = usePopularPosts();
  return <PopularPostsContext.Provider value={popular}>{children}</PopularPostsContext.Provider>;
}

export function usePopularPostsContext(): PopularPostsState {
  const popular = useContext(PopularPostsContext);
  if (popular === null) {
    throw new Error("PopularPostsProvider 안에서만 사용할 수 있습니다.");
  }
  return popular;
}

/** 인기글 번호 목록. 비로그인은 제목·가명만 보고, 선택하면 로그인 화면으로 이동한다. */
export function PopularPostList({
  popular,
  signedIn,
  emptyText = "최근 48시간 동안 올라온 글이 없어요.",
}: {
  popular: PopularPostsState;
  signedIn: boolean;
  emptyText?: string;
}) {
  if (popular.failed) {
    return <p className="mt-3 text-sm text-[#999]">인기 글을 불러오지 못했어요.</p>;
  }
  if (popular.items === null) {
    return (
      <div aria-label="인기 글 불러오는 중" className="mt-3 flex flex-col gap-3">
        {[0, 1, 2].map((key) => (
          <div key={key} className="h-10 animate-pulse rounded bg-[#f5f5f5]" />
        ))}
      </div>
    );
  }
  if (popular.items.length === 0) {
    return <p className="mt-3 text-sm text-[#999]">{emptyText}</p>;
  }
  return (
    <ol className="divide-y divide-[#e1e7ed]">
      {popular.items.map((post, index) => (
        <li key={post.id}>
          <Link
            href={signedIn ? ROUTES.communityView(post.id) : ROUTES.auth}
            className="flex items-start gap-3 py-3 hover:text-primary"
          >
            <span aria-hidden className="shrink-0 font-semibold text-primary tabular-nums">
              {index + 1}
            </span>
            <h3 className="line-clamp-2 text-sm break-keep text-[#222]">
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
  );
}

/** 인기글 상자: 제목·기간 표시와 목록. 접고 펼치는 기능 없이 항상 펼쳐 둔다. */
export function PopularPostsCard({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn("rounded-xl border border-[#e1e7ed] bg-white px-4 pt-4 pb-5", className)}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#e1e7ed] pb-3">
        <h2 className="text-lg font-bold text-[#17202a]">{title}</h2>
        <span className="text-xs text-[#667085]">최근 48시간</span>
      </div>
      {children}
    </section>
  );
}

/** lg 미만 피드 위의 인기글. PC는 사이드바가 같은 데이터를 보여 준다 (S15P31B103-288). */
export function MobilePopularPosts() {
  const popular = usePopularPostsContext();
  const { status, user } = useAuth();
  return (
    <PopularPostsCard title="지금 인기 있는 글" className="mb-6 lg:hidden">
      <PopularPostList popular={popular} signedIn={status === "authenticated" && user !== null} />
    </PopularPostsCard>
  );
}

/**
 * 주제 화면의 "이 주제의 인기 글". 주제 화면은 로그인 사용자만 본다. 불러오는 중·글 없음·실패이면 영역을 그리지 않아 주제 글 목록을
 * 가리거나 빈 상자를 남기지 않는다.
 */
export function TopicPopularPosts({ topicId }: { topicId: number }) {
  const popular = usePopularPosts(topicId);
  if (popular.failed || popular.items === null || popular.items.length === 0) return null;
  return (
    <PopularPostsCard title="이 주제의 인기 글" className="mb-6">
      <PopularPostList popular={popular} signedIn />
    </PopularPostsCard>
  );
}
