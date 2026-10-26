"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Bot, ChevronRight, Eye, MessageSquareMore, Pencil } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import { COMMUNITY_DEFAULT_SORT, COMMUNITY_SORT_OPTIONS } from "@/features/community/constants";
import { ContentMenu } from "@/features/community/components/ContentMenu";
import { LikeButton } from "@/features/community/components/LikeButton";
import { formatRelativeTime } from "@/features/community/format-time";
import { MOCK_PERSONAS } from "@/features/community/mocks/community";
import type {
  CommunityFeedPage,
  CommunityLikeState,
  CommunityPostSort,
  CommunityPostSummary,
} from "@/features/community/types";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { cn } from "@/lib/utils";

/** 페르소나 화면이 생기기 전까지 연결 대상 */
const PENDING_HREF = ROUTES.comingSoon;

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

/** 커뮤니티 본문: 글쓰기 입력, 페르소나, 정렬, 글 목록 */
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
      <h1 className="sr-only">잡이스 커뮤니티</h1>
      <Link
        href={isGuest ? ROUTES.auth : ROUTES.communityWrite}
        className="mb-5 flex w-full items-center gap-2.5 border-b border-[#e5e5e5] px-1 pt-2.5 pb-4 text-[#999] hover:text-[#777]"
      >
        <Pencil aria-hidden className="size-5" />
        <span className="text-sm">무슨 이야기를 나누고 싶은가요?</span>
      </Link>

      <section aria-label="합격요정 페르소나" className="mb-7">
        <ul className="flex [scrollbar-width:none] items-start gap-3 overflow-x-auto">
          {MOCK_PERSONAS.map((persona) => (
            <li key={persona.id} className="shrink-0">
              <Link href={PENDING_HREF} className="flex w-14 flex-col items-center gap-1.5">
                <span className="relative block size-14">
                  {persona.companyName ? (
                    <CompanyLogo
                      companyName={persona.companyName}
                      className="size-14 rounded-full border border-[#e5e5e5] text-lg"
                    />
                  ) : (
                    <span className="flex size-14 items-center justify-center rounded-full border border-[#e5e5e5] bg-accent text-2xl">
                      ☁️
                    </span>
                  )}
                  {persona.companyName && (
                    <span className="absolute right-0 bottom-0 flex size-[22px] items-center justify-center rounded-full border border-[#e5e5e5] bg-mint/40">
                      <Bot aria-hidden className="size-3.5 text-navy" />
                    </span>
                  )}
                </span>
                <span className="w-full truncate text-center text-[11px] text-[#555]">
                  {persona.name}
                </span>
              </Link>
            </li>
          ))}
          <li className="shrink-0 self-center">
            <Link
              href={PENDING_HREF}
              className="inline-flex items-center gap-0.5 px-1 text-sm whitespace-nowrap text-[#555]"
            >
              더 보기
              <ChevronRight aria-hidden className="size-3.5" />
            </Link>
          </li>
        </ul>
      </section>

      <div className="mb-2 flex items-center gap-2">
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
                  "inline-flex h-9 items-center rounded-full border px-3.5 text-sm",
                  selected
                    ? "border-primary/40 bg-accent font-semibold text-primary"
                    : "border-[#e5e5e5] bg-white text-[#555] hover:text-[#222]",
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
                <PostItem
                  post={post}
                  isFirst={index === 0}
                  signedIn={!isGuest}
                  now={feed.fetchedAt}
                  onLikeChange={(state) => updateLike(post.id, state)}
                  onBlocked={removeAuthor}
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

function PostItem({
  post,
  isFirst,
  signedIn,
  now,
  onLikeChange,
  onBlocked,
}: {
  post: CommunityPostSummary;
  isFirst: boolean;
  signedIn: boolean;
  now: number;
  onLikeChange: (state: CommunityLikeState) => void;
  onBlocked: (memberId: number) => void;
}) {
  // 비로그인은 글을 누르면 로그인 화면으로 이동한다.
  const href = signedIn ? ROUTES.communityView(post.id) : ROUTES.auth;
  return (
    <article className={isFirst ? "pt-2 pb-[22px]" : "pt-8 pb-[22px]"}>
      <header className="mb-3 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
          <span className="truncate font-semibold text-[#333]">{post.author.nickname}</span>
          <span className="shrink-0 text-[13px] text-[#777]">
            · <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt, now)}</time>
          </span>
        </div>
        <ContentMenu
          target={{ type: "POST", id: post.id }}
          author={post.author}
          onBlocked={onBlocked}
        />
      </header>

      <Link href={href} className="block">
        <h3 className="mb-1.5 line-clamp-2 text-[17px] font-bold break-keep text-[#222] md:text-xl">
          {post.type === "POLL" && (
            <>
              <span className="text-primary">투표</span> ·{" "}
            </>
          )}
          {post.title}
        </h3>
        <p className="line-clamp-6 max-w-[640px] leading-relaxed whitespace-pre-line text-[#333]">
          {post.bodyPreview}
        </p>
      </Link>

      <div className="mt-3 flex items-center gap-1 text-sm text-[#777]">
        <LikeButton
          postId={post.id}
          liked={post.likedByMe}
          likeCount={post.likeCount}
          signedIn={signedIn}
          onChange={onLikeChange}
          className="-ml-2"
        />
        <Link href={href} className="flex h-9 items-center gap-1.5 px-2 hover:text-[#555]">
          <MessageSquareMore aria-hidden className="size-5 text-[#999]" />
          {post.commentCount > 0 ? post.commentCount.toLocaleString("ko-KR") : "댓글"}
        </Link>
        <span className="flex h-9 items-center gap-1.5 px-2">
          <Eye aria-hidden className="size-5 text-[#999]" />
          <span className="sr-only">조회수</span>
          {post.viewCount.toLocaleString("ko-KR")}
        </span>
      </div>
    </article>
  );
}
