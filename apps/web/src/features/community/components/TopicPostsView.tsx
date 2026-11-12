"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, Pencil } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { CommunityApiError, communityApi } from "@/features/community/api";
import { TopicPopularPosts } from "@/features/community/components/PopularPosts";
import { PostListItem } from "@/features/community/components/PostListItem";
import { COMMUNITY_DEFAULT_SORT, COMMUNITY_SORT_OPTIONS } from "@/features/community/constants";
import type {
  CommunityFeedPage,
  CommunityLikeState,
  CommunityPostSort,
  CommunityTopicSummary,
} from "@/features/community/types";
import { cn } from "@/lib/utils";

type TopicState =
  | { status: "ready"; topicId: number; topic: CommunityTopicSummary }
  | { status: "notFound"; topicId: number }
  | { status: "error"; topicId: number };

type ListState = CommunityFeedPage & {
  topicId: number;
  /** 응답이 어떤 정렬의 결과인지. 정렬을 바꾼 뒤 늦게 온 응답을 버리는 데 쓴다. */
  sort: CommunityPostSort;
  fetchedAt: number;
};

function parseTopicId(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/** 주제별 글(/community/topic/?id=). 피드와 같은 정렬 4종·더 보기이고 로그인 사용자만 볼 수 있다. */
export function TopicPostsView() {
  const searchParams = useSearchParams();
  const topicId = parseTopicId(searchParams.get("id"));
  const { status: authStatus } = useAuth();
  const [topicView, setTopicView] = useState<TopicState | null>(null);
  const [sort, setSort] = useState<CommunityPostSort>(COMMUNITY_DEFAULT_SORT);
  const [list, setList] = useState<ListState | null>(null);
  const [listFailed, setListFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (topicId === null || authStatus !== "authenticated") return;
    let active = true;
    communityApi.getTopic(topicId).then(
      (topic) => {
        if (active) setTopicView({ status: "ready", topicId, topic });
      },
      (error: unknown) => {
        if (!active) return;
        setTopicView(
          error instanceof CommunityApiError && error.status === 404
            ? { status: "notFound", topicId }
            : { status: "error", topicId },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [topicId, authStatus, reloadKey]);

  useEffect(() => {
    if (topicId === null || authStatus !== "authenticated") return;
    let active = true;
    communityApi.getTopicPosts(topicId, { sort, page: 0 }).then(
      (page) => {
        if (!active) return;
        setList({ ...page, topicId, sort, fetchedAt: Date.now() });
        setListFailed(false);
      },
      () => {
        if (active) setListFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [topicId, authStatus, sort, reloadKey]);

  if (topicId === null) return <Message text="주제를 찾을 수 없어요." />;
  if (authStatus === "loading") return <ListSkeleton />;
  if (authStatus !== "authenticated") {
    return (
      <div>
        <BackLink />
        <div className="mt-6 rounded-lg border border-[#e5e5e5] px-6 py-16 text-center">
          <p className="font-semibold text-[#333]">로그인 후 모든 게시글을 읽을 수 있어요!</p>
          <Link
            href={ROUTES.auth}
            className="mt-4 inline-flex h-10 items-center rounded bg-primary px-6 text-sm font-semibold text-white hover:bg-primary/90"
          >
            로그인
          </Link>
        </div>
      </div>
    );
  }

  const currentTopic = topicView?.topicId === topicId ? topicView : null;
  if (currentTopic === null) return <ListSkeleton />;
  if (currentTopic.status === "notFound") return <Message text="주제를 찾을 수 없어요." />;
  if (currentTopic.status === "error" || listFailed) {
    return (
      <div>
        <BackLink />
        <div className="py-16 text-center text-sm text-[#777]">
          <p>글 목록을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => {
              setTopicView(null);
              setList(null);
              setListFailed(false);
              setReloadKey((key) => key + 1);
            }}
            className="mt-3 h-9 rounded border border-[#e5e5e5] px-4 text-[#333] hover:bg-[#f5f5f5]"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  const { topic } = currentTopic;
  const current = list?.topicId === topicId && list.sort === sort ? list : null;
  const targetId = topicId;

  function changeSort(next: CommunityPostSort) {
    if (next === sort) return;
    setSort(next);
    setMoreFailed(false);
  }

  function patchItems(patch: (items: ListState["items"]) => ListState["items"]) {
    setList((prev) =>
      prev && prev.topicId === targetId ? { ...prev, items: patch(prev.items) } : prev,
    );
  }

  function updateLike(postId: number, state: CommunityLikeState) {
    patchItems((items) =>
      items.map((post) =>
        post.id === postId ? { ...post, likedByMe: state.liked, likeCount: state.likeCount } : post,
      ),
    );
  }

  async function loadMore() {
    if (!current || loadingMore) return;
    const requestedSort = current.sort;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await communityApi.getTopicPosts(targetId, {
        sort: requestedSort,
        page: current.page + 1,
      });
      setList((prev) => {
        if (!prev || prev.topicId !== targetId || prev.sort !== requestedSort) return prev;
        // 페이지 사이에 집계 수가 바뀌면 같은 글이 다시 올 수 있어 중복을 뺀다.
        const seen = new Set(prev.items.map((post) => post.id));
        return {
          ...prev,
          ...next,
          items: [...prev.items, ...next.items.filter((post) => !seen.has(post.id))],
          topicId: targetId,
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

  return (
    <div>
      <BackLink />
      <div className="mt-4 mb-5 flex flex-wrap items-center gap-3">
        <h1 className="min-w-0 text-xl font-bold break-keep text-[#222]">
          <span className="text-[#999]"># </span>
          {topic.name}
          <span className="ml-2 text-base font-normal text-[#777]">
            · 글 {topic.postCount.toLocaleString("ko-KR")}
          </span>
        </h1>
        <Link
          href={ROUTES.communityWriteWithTopic(topic.id)}
          className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90"
        >
          <Pencil aria-hidden className="size-4" />이 주제로 글쓰기
        </Link>
      </div>

      <TopicPopularPosts topicId={topic.id} />

      <div role="group" aria-label="글 정렬" className="mb-2 flex flex-wrap items-center gap-1.5">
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

      {current === null ? (
        <ListSkeleton />
      ) : current.items.length === 0 ? (
        <p className="py-16 text-center text-sm text-[#777]">
          아직 이 주제의 글이 없어요. 첫 이야기를 남겨 보세요.
        </p>
      ) : (
        <ul className="divide-y divide-[#e5e5e5]">
          {current.items.map((post, index) => (
            <li key={post.id}>
              <PostListItem
                post={post}
                isFirst={index === 0}
                signedIn
                now={current.fetchedAt}
                onLikeChange={(state) => updateLike(post.id, state)}
                onBlocked={(memberId) =>
                  patchItems((items) => items.filter((item) => item.author.memberId !== memberId))
                }
                onDeleted={() => patchItems((items) => items.filter((item) => item.id !== post.id))}
              />
            </li>
          ))}
        </ul>
      )}

      {current?.hasNext && (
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
            <p role="alert" className="mt-2 text-sm text-red-600">
              글을 더 불러오지 못했어요. 다시 눌러 주세요.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function BackLink() {
  return (
    <Link
      href={ROUTES.community}
      className="inline-flex items-center gap-0.5 text-sm text-[#777] hover:text-[#333]"
    >
      <ChevronLeft aria-hidden className="size-4" />
      커뮤니티
    </Link>
  );
}

function Message({ text }: { text: string }) {
  return (
    <div>
      <BackLink />
      <p className="py-16 text-center text-sm text-[#777]">{text}</p>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-label="글 목록 불러오는 중" className="animate-pulse">
      <div className="mb-4 h-4 w-20 rounded bg-[#f1f1f1]" />
      <div className="mb-6 h-7 w-48 rounded bg-[#f1f1f1]" />
      <div className="h-24 rounded bg-[#f5f5f5]" />
    </div>
  );
}
