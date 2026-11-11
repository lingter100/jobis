"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Pencil } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import { COMMUNITY_DEFAULT_SORT, COMMUNITY_SORT_OPTIONS } from "@/features/community/constants";
import { MobilePopularPosts } from "@/features/community/components/PopularPosts";
import { PostListItem } from "@/features/community/components/PostListItem";
import type {
  CommunityFeedPage,
  CommunityLikeState,
  CommunityPostSort,
} from "@/features/community/types";
import { cn } from "@/lib/utils";

type FeedState = CommunityFeedPage & {
  /** 응답이 어떤 정렬의 결과인지. 정렬을 바꾼 뒤 늦게 온 "더 보기" 응답을 버리는 데 쓴다. */
  sort: CommunityPostSort;
  /** 상대 시각 표시 기준 */
  fetchedAt: number;
};

type LoadState = "loading" | "ready" | "error";

function parseSort(value: string | null): CommunityPostSort {
  return (
    COMMUNITY_SORT_OPTIONS.find((option) => option.value === value)?.value ?? COMMUNITY_DEFAULT_SORT
  );
}

/** 커뮤니티 본문: 글쓰기 입력, 정렬, 글 목록 */
export function CommunityFeed() {
  const { status: authStatus } = useAuth();
  const searchParams = useSearchParams();
  // 글 작성 후 /community?sort=LATEST로 돌아오면 새 글이 맨 위에 보인다.
  const [sort, setSort] = useState<CommunityPostSort>(() => parseSort(searchParams.get("sort")));
  const [feed, setFeed] = useState<FeedState | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // 로그인 여부에 따라 응답(차단 필터·4개 제한)이 달라지므로 인증 확인이 끝난 뒤, 상태가 바뀔 때마다 다시 불러온다.
  useEffect(() => {
    if (authStatus === "loading") return;
    let active = true;
    communityApi.getFeed({ sort, page: 0 }).then(
      (page) => {
        if (!active) return;
        setFeed({ ...page, sort, fetchedAt: Date.now() });
        setLoadState("ready");
      },
      () => {
        if (active) setLoadState("error");
      },
    );
    return () => {
      active = false;
    };
  }, [authStatus, sort, reloadKey]);

  function changeSort(next: CommunityPostSort) {
    if (next === sort) return;
    setSort(next);
    setLoadState("loading");
    setMoreFailed(false);
  }

  function retry() {
    setLoadState("loading");
    setReloadKey((key) => key + 1);
  }

  async function loadMore() {
    if (!feed || loadingMore) return;
    const requestedSort = feed.sort;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await communityApi.getFeed({ sort: requestedSort, page: feed.page + 1 });
      setFeed((prev) => {
        if (!prev || prev.sort !== requestedSort) return prev;
        // 페이지 사이에 집계 수가 바뀌면 같은 글이 다시 올 수 있어 중복을 뺀다.
        const seen = new Set(prev.items.map((post) => post.id));
        return {
          ...prev,
          ...next,
          items: [...prev.items, ...next.items.filter((post) => !seen.has(post.id))],
          sort: requestedSort,
          fetchedAt: prev.fetchedAt,
        };
      });
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  const isGuest = feed?.limited ?? authStatus !== "authenticated";

  /** 차단한 사용자의 글을 다시 불러오지 않고 바로 지운다. */
  function removeAuthor(memberId: number) {
    setFeed((prev) =>
      prev
        ? { ...prev, items: prev.items.filter((post) => post.author.memberId !== memberId) }
        : prev,
    );
  }

  /** 삭제한 내 글을 다시 불러오지 않고 바로 지운다. */
  function removePost(postId: number) {
    setFeed((prev) =>
      prev ? { ...prev, items: prev.items.filter((post) => post.id !== postId) } : prev,
    );
  }

  function updateLike(postId: number, state: CommunityLikeState) {
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.map((post) =>
              post.id === postId
                ? { ...post, likedByMe: state.liked, likeCount: state.likeCount }
                : post,
            ),
          }
        : prev,
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-tight text-[#17202a]">커뮤니티</h1>
        <Link
          href={isGuest ? ROUTES.auth : ROUTES.communityWrite}
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90"
        >
          <Pencil aria-hidden className="size-4" />
          글쓰기
        </Link>
      </div>
      <p className="mt-2 mb-6 text-sm leading-6 text-[#667085]">
        취업 준비 경험과 궁금한 점을 함께 나눠 보세요.
      </p>

      <MobilePopularPosts />

      <div className="mb-2 flex items-center gap-2 border-b border-[#dce2e8]">
        <div role="group" aria-label="글 정렬" className="flex flex-wrap items-center gap-1.5">
          {COMMUNITY_SORT_OPTIONS.map((option) => {
            const selected = option.value === sort;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={selected}
                onClick={() => changeSort(option.value)}
                className={cn(
                  "inline-flex min-h-11 items-center border-b-2 px-3.5 text-sm",
                  selected
                    ? "border-primary font-semibold text-primary"
                    : "border-transparent text-[#555] hover:text-primary",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
        {/* PC는 사이드바에서, 모바일은 여기서 차단 목록으로 간다. */}
        {!isGuest && (
          <Link
            href={ROUTES.communityBlocks}
            className="ml-auto shrink-0 text-[13px] text-[#777] hover:text-[#333] lg:hidden"
          >
            차단 관리
          </Link>
        )}
      </div>

      {loadState === "loading" && <FeedSkeleton />}

      {loadState === "error" && (
        <div className="py-16 text-center text-sm text-[#777]">
          <p>글 목록을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 h-9 rounded border border-[#e5e5e5] px-4 text-[#333] hover:bg-[#f5f5f5]"
          >
            다시 시도
          </button>
        </div>
      )}

      {loadState === "ready" && feed && feed.items.length === 0 && (
        <p className="py-16 text-center text-sm text-[#777]">
          아직 글이 없어요. 첫 이야기를 남겨 보세요.
        </p>
      )}

      {loadState === "ready" && feed && feed.items.length > 0 && (
        <div className={cn("relative", feed.limited && "pb-28")}>
          <ul className="divide-y divide-[#e5e5e5]">
            {feed.items.map((post, index) => (
              <li key={post.id}>
                <PostListItem
                  post={post}
                  isFirst={index === 0}
                  signedIn={!isGuest}
                  now={feed.fetchedAt}
                  onLikeChange={(state) => updateLike(post.id, state)}
                  onBlocked={removeAuthor}
                  onDeleted={() => removePost(post.id)}
                />
              </li>
            ))}
          </ul>

          {feed.limited && <GuestOverlay />}
        </div>
      )}

      {loadState === "ready" && feed?.hasNext && (
        <div className="pt-6 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="h-10 w-full max-w-[320px] rounded border border-[#e5e5e5] text-sm text-[#333] hover:bg-[#f5f5f5] disabled:text-[#999]"
          >
            {loadingMore ? "불러오는 중…" : "더 보기"}
          </button>
          {moreFailed && (
            <p role="alert" className="mt-2 text-sm text-[#d33]">
              글을 더 불러오지 못했어요. 다시 눌러 주세요.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** 비로그인 미리보기: 마지막 글부터 점점 흰색으로 덮고 로그인을 안내한다. */
function GuestOverlay() {
  return (
    <div className="absolute inset-x-0 bottom-0 flex h-80 flex-col items-center justify-end bg-gradient-to-b from-white/0 via-white/90 to-white pb-4 text-center">
      <p className="mb-3 text-[15px] font-semibold text-[#333]">
        로그인 후 모든 게시글을 읽을 수 있어요!
      </p>
      <Link
        href={ROUTES.auth}
        className="inline-flex h-10 items-center rounded bg-primary px-6 text-sm font-semibold text-white hover:bg-primary/90"
      >
        로그인
      </Link>
    </div>
  );
}

function FeedSkeleton() {
  return (
    <ul aria-label="글 목록 불러오는 중" className="divide-y divide-[#e5e5e5]">
      {[0, 1, 2].map((key) => (
        <li key={key} className="animate-pulse py-6">
          <div className="mb-3 h-4 w-32 rounded bg-[#f1f1f1]" />
          <div className="mb-2 h-5 w-3/4 rounded bg-[#f1f1f1]" />
          <div className="h-4 w-full rounded bg-[#f5f5f5]" />
        </li>
      ))}
    </ul>
  );
}
