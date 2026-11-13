"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Pencil } from "lucide-react";

import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import {
  COMMUNITY_DEFAULT_SORT,
  COMMUNITY_SORT_OPTIONS,
  parseSearchQuery,
} from "@/features/community/constants";
import { MobilePopularPosts } from "@/features/community/components/PopularPosts";
import { PostListItem } from "@/features/community/components/PostListItem";
import { PostSearchBox } from "@/features/community/components/PostSearchBox";
import type {
  CommunityLikeState,
  CommunityPostSort,
  CommunitySearchPage,
} from "@/features/community/types";
import { cn } from "@/lib/utils";

type FeedState = CommunitySearchPage & {
  /** 응답이 어떤 목록(정렬 또는 검색어)의 결과인지. 목록을 바꾼 뒤 늦게 온 응답을 버리는 데 쓴다. */
  key: string;
  sort: CommunityPostSort;
  /** 검색 결과면 검색어, 피드면 빈 문자열 */
  query: string;
  /** 상대 시각 표시 기준 */
  fetchedAt: number;
};

type LoadState = "loading" | "ready" | "error";

function parseSort(value: string | null): CommunityPostSort {
  return (
    COMMUNITY_SORT_OPTIONS.find((option) => option.value === value)?.value ?? COMMUNITY_DEFAULT_SORT
  );
}

function listKeyOf(query: string, sort: CommunityPostSort) {
  return query ? `q:${query}` : `sort:${sort}`;
}

/** 피드도 검색 결과와 같은 모양으로 맞춘다(바꾼 검색어 없음, 제안 없음). */
async function fetchPage(
  query: string,
  sort: CommunityPostSort,
  page: number,
): Promise<CommunitySearchPage> {
  if (query) return communityApi.searchPosts(query, { page });
  const feed = await communityApi.getFeed({ sort, page });
  return { ...feed, alternateQuery: null, suggestions: [] };
}

/**
 * 커뮤니티 본문: 글쓰기, 검색, 정렬, 글 목록. 검색어는 주소(?q=)에 두어 글을 열었다 돌아와도 결과가 남는다. 검색 중에는 같은 목록 자리에
 * 최신순 검색 결과를 보여 준다 (S15P31B103-288). 검색은 로그인 사용자만 한다.
 */
export function CommunityFeed() {
  const { status: authStatus } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // 글 작성 후 /community?sort=LATEST로 돌아오면 새 글이 맨 위에 보인다.
  const [sort, setSort] = useState<CommunityPostSort>(() => parseSort(searchParams.get("sort")));
  const [feed, setFeed] = useState<FeedState | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const urlQuery = parseSearchQuery(searchParams.get("q"));
  const query = authStatus === "authenticated" ? urlQuery : "";
  const listKey = listKeyOf(query, sort);

  // 로그인 여부에 따라 응답(차단 필터·4개 제한)이 달라지므로 인증 확인이 끝난 뒤, 상태가 바뀔 때마다 다시 불러온다.
  useEffect(() => {
    if (authStatus === "loading") return;
    let active = true;
    fetchPage(query, sort, 0).then(
      (page) => {
        if (!active) return;
        setFeed({ ...page, key: listKeyOf(query, sort), sort, query, fetchedAt: Date.now() });
        setLoadState("ready");
      },
      () => {
        if (active) setLoadState("error");
      },
    );
    return () => {
      active = false;
    };
  }, [authStatus, sort, query, reloadKey]);

  function changeSort(next: CommunityPostSort) {
    if (next === sort) return;
    setSort(next);
    setLoadState("loading");
    setMoreFailed(false);
  }

  /** 정렬 등 다른 주소 값은 두고 검색어만 바꾼다. 새 기록을 쌓지 않는다. */
  function replaceQuery(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    if (next) params.set("q", next);
    else params.delete("q");
    const search = params.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  function search(next: string) {
    if (authStatus !== "authenticated") {
      router.push(ROUTES.auth);
      return;
    }
    if (next === query) return;
    setLoadState("loading");
    setMoreFailed(false);
    replaceQuery(next);
  }

  function clearSearch() {
    if (!searchParams.has("q")) return;
    if (query) setLoadState("loading");
    setMoreFailed(false);
    replaceQuery("");
  }

  function retry() {
    setLoadState("loading");
    setReloadKey((key) => key + 1);
  }

  async function loadMore() {
    if (!feed || loadingMore) return;
    const { key: requestedKey, sort: requestedSort, query: requestedQuery } = feed;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await fetchPage(requestedQuery, requestedSort, feed.page + 1);
      setFeed((prev) => {
        if (!prev || prev.key !== requestedKey) return prev;
        // 페이지 사이에 집계 수가 바뀌면 같은 글이 다시 올 수 있어 중복을 뺀다.
        const seen = new Set(prev.items.map((post) => post.id));
        return {
          ...prev,
          ...next,
          items: [...prev.items, ...next.items.filter((post) => !seen.has(post.id))],
          key: requestedKey,
          sort: requestedSort,
          query: requestedQuery,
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

  // 목록을 바꾼 직후(주소의 검색어가 먼저 바뀐 경우 포함)에는 이전 목록 대신 불러오는 중으로 보인다.
  const current = feed?.key === listKey ? feed : null;
  const ready = loadState === "ready" && current !== null;

  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-[15px] font-semibold text-[#1c1d22]">커뮤니티</h2>
        <Link
          href={isGuest ? ROUTES.auth : ROUTES.communityWrite}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d]"
        >
          <Pencil aria-hidden className="size-4" />
          글쓰기
        </Link>
      </div>
      <p className="mt-1 mb-5 text-[13px] leading-6 text-[#5c5e68]">
        취업 준비 경험과 궁금한 점을 함께 나눠 보세요.
      </p>

      <MobilePopularPosts />

      <PostSearchBox key={urlQuery} query={query} onSearch={search} onClear={clearSearch} />

      <div className="mb-2 flex min-h-11 items-center gap-2 border-b border-[#ececea]">
        {query ? (
          <p className="min-w-0 truncate text-sm text-[#5c5e68]">
            <span className="font-semibold text-[#1c1d22]">‘{query}’</span> 검색 결과 · 최신순
            {current?.alternateQuery && (
              <span className="text-[#5c5e68]"> · 함께 찾은 검색어 ‘{current.alternateQuery}’</span>
            )}
          </p>
        ) : (
          <>
            {/* 모바일은 내 활동·차단 관리 링크와 한 줄에 두려고 정렬을 선택 목록으로 고른다. */}
            <div className="lg:hidden">
              <NativeSelect
                aria-label="글 정렬"
                size="sm"
                value={sort}
                onChange={(event) => changeSort(event.target.value as CommunityPostSort)}
                className="font-semibold text-[#1c1d22]"
              >
                {COMMUNITY_SORT_OPTIONS.map((option) => (
                  <NativeSelectOption key={option.value} value={option.value}>
                    {option.label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div
              role="group"
              aria-label="글 정렬"
              className="hidden flex-wrap items-center gap-1.5 lg:flex"
            >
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
          </>
        )}
        {/* PC는 사이드바에서, 모바일은 여기서 내 활동·차단 목록으로 간다. */}
        {!isGuest && (
          <div className="ml-auto flex shrink-0 items-center gap-3 lg:hidden">
            <Link
              href={ROUTES.communityActivity}
              className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
            >
              내 활동
            </Link>
            <Link
              href={ROUTES.communityBlocks}
              className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22]"
            >
              차단 관리
            </Link>
          </div>
        )}
      </div>

      {(loadState === "loading" || (loadState === "ready" && current === null)) && <FeedSkeleton />}

      {loadState === "error" && (
        <div className="py-16 text-center text-sm text-[#5c5e68]">
          <p>글 목록을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-3 h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            다시 시도
          </button>
        </div>
      )}

      {ready && current.items.length === 0 && (
        <div className="py-16 text-center text-sm text-[#5c5e68]">
          <p>
            {current.query
              ? `‘${current.query}’에 맞는 글이 없어요.`
              : "아직 글이 없어요. 첫 이야기를 남겨 보세요."}
          </p>
          {/* 이름이 비슷한 주제 제안 (EXP-0178). 누르면 그 이름으로 다시 검색한다. */}
          {current.suggestions.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <span>혹시 이 주제를 찾으셨나요?</span>
              {current.suggestions.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => search(topic.name)}
                  className="inline-flex h-9 items-center rounded-full border border-[#d8d8d4] bg-white px-3.5 text-sm font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
                >
                  {topic.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {ready && current.items.length > 0 && (
        <div className={cn("relative", current.limited && "pb-28")}>
          <ul className="divide-y divide-[#ececea]">
            {current.items.map((post, index) => (
              <li key={post.id}>
                <PostListItem
                  post={post}
                  isFirst={index === 0}
                  signedIn={!isGuest}
                  now={current.fetchedAt}
                  onLikeChange={(state) => updateLike(post.id, state)}
                  onBlocked={removeAuthor}
                  onDeleted={() => removePost(post.id)}
                />
              </li>
            ))}
          </ul>

          {current.limited && <GuestOverlay />}
        </div>
      )}

      {ready && current.hasNext && (
        <div className="pt-6 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="h-9 w-full max-w-[320px] rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:text-[#8a8c95]"
          >
            {loadingMore ? "불러오는 중…" : "더 보기"}
          </button>
          {moreFailed && (
            <p role="alert" className="mt-2 text-sm text-[#b0452f]">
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
      <p className="mb-3 text-[15px] font-semibold text-[#1c1d22]">
        로그인 후 모든 게시글을 읽을 수 있어요!
      </p>
      <Link
        href={ROUTES.auth}
        className="inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
      >
        로그인
      </Link>
    </div>
  );
}

function FeedSkeleton() {
  return (
    <ul aria-label="글 목록 불러오는 중" className="divide-y divide-[#ececea]">
      {[0, 1, 2].map((key) => (
        <li key={key} className="animate-pulse py-6">
          <div className="mb-3 h-4 w-32 rounded bg-[#f1f1ee]" />
          <div className="mb-2 h-5 w-3/4 rounded bg-[#f1f1ee]" />
          <div className="h-4 w-full rounded bg-[#f6f6f4]" />
        </li>
      ))}
    </ul>
  );
}
