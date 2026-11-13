"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { communityApi } from "@/features/community/api";
import { PostListItem } from "@/features/community/components/PostListItem";
import { formatRelativeTime } from "@/features/community/format-time";
import type {
  CommunityLikeState,
  CommunityMyComment,
  CommunityPostSummary,
} from "@/features/community/types";
import { cn } from "@/lib/utils";

const TABS = [
  { value: "posts", label: "내 글" },
  { value: "comments", label: "내 댓글" },
  { value: "likes", label: "좋아요한 글" },
] as const;

type Tab = (typeof TABS)[number]["value"];

type ListState =
  | { tab: "posts" | "likes"; items: CommunityPostSummary[]; page: number; hasNext: boolean }
  | { tab: "comments"; items: CommunityMyComment[]; page: number; hasNext: boolean };

type Loaded = ListState & { key: string; fetchedAt: number };

function parseTab(value: string | null): Tab {
  return TABS.find((tab) => tab.value === value)?.value ?? "posts";
}

/** 탭별 한 페이지. 내 글은 사용자별 작성 글 API를 그대로 쓴다. */
async function fetchTab(tab: Tab, memberId: number, page: number): Promise<ListState> {
  if (tab === "comments") {
    const result = await communityApi.getMyComments(page);
    return { tab, items: result.items, page: result.page, hasNext: result.hasNext };
  }
  const result =
    tab === "likes"
      ? await communityApi.getMyLikes(page)
      : await communityApi.getMemberPosts(memberId, page);
  return { tab, items: result.items, page: result.page, hasNext: result.hasNext };
}

const EMPTY_TEXT: Record<Tab, string> = {
  posts: "아직 쓴 글이 없어요.",
  comments: "아직 쓴 댓글이 없어요.",
  likes: "아직 좋아요한 글이 없어요.",
};

/**
 * 내 활동(/community/activity/?tab=): 내 글·내 댓글·좋아요한 글 (S15P31B103-288). 탭은 주소에 두어 글을 열었다 돌아와도 유지된다.
 * 숨김·삭제된 글과 차단한 회원의 글은 서버가 빼서 보낸다. 로그인 사용자만 본다.
 */
export function ActivityView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = parseTab(searchParams.get("tab"));
  const { status: authStatus, user } = useAuth();
  const memberId = authStatus === "authenticated" && user ? user.id : null;
  const key = `${tab}:${memberId}`;
  const [list, setList] = useState<Loaded | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  useEffect(() => {
    if (memberId === null) return;
    let active = true;
    const requestKey = `${tab}:${memberId}`;
    fetchTab(tab, memberId, 0).then(
      (page) => {
        if (!active) return;
        setList({ ...page, key: requestKey, fetchedAt: Date.now() } as Loaded);
        setFailedKey(null);
      },
      () => {
        if (active) setFailedKey(requestKey);
      },
    );
    return () => {
      active = false;
    };
  }, [tab, memberId, reloadKey]);

  function changeTab(next: Tab) {
    if (next === tab) return;
    setMoreFailed(false);
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  }

  if (authStatus === "loading") return <ListSkeleton />;
  if (memberId === null) {
    return (
      <div>
        <BackLink />
        <div className="mt-6 rounded-lg border border-[#e5e5e5] px-6 py-16 text-center">
          <p className="font-semibold text-[#333]">로그인 후 내 활동을 볼 수 있어요.</p>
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

  const current = list?.key === key ? list : null;
  const failed = failedKey === key;
  const targetId = memberId;

  function patchPosts(patch: (items: CommunityPostSummary[]) => CommunityPostSummary[]) {
    setList((prev) =>
      prev && prev.key === key && prev.tab !== "comments"
        ? { ...prev, items: patch(prev.items) }
        : prev,
    );
  }

  function updateLike(postId: number, state: CommunityLikeState) {
    patchPosts((items) =>
      items.map((post) =>
        post.id === postId ? { ...post, likedByMe: state.liked, likeCount: state.likeCount } : post,
      ),
    );
  }

  async function loadMore() {
    if (!current || loadingMore) return;
    const requested = current;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await fetchTab(requested.tab, targetId, requested.page + 1);
      setList((prev) => {
        if (!prev || prev.key !== requested.key || prev.tab !== next.tab) return prev;
        // 페이지 사이에 새 항목이 생기면 같은 항목이 다시 올 수 있어 중복을 뺀다.
        const seen = new Set(prev.items.map((item) => item.id));
        const items = [
          ...prev.items,
          ...next.items.filter((item: { id: number }) => !seen.has(item.id)),
        ];
        return { ...prev, items, page: next.page, hasNext: next.hasNext } as Loaded;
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
      <h1 className="mt-4 mb-5 text-xl font-bold text-[#222]">내 활동</h1>

      <div role="tablist" aria-label="내 활동" className="mb-2 flex border-b border-[#dce2e8]">
        {TABS.map((option) => {
          const selected = option.value === tab;
          return (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => changeTab(option.value)}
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

      {failed ? (
        <div className="py-16 text-center text-sm text-[#777]">
          <p>목록을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => {
              setFailedKey(null);
              setReloadKey((value) => value + 1);
            }}
            className="mt-3 h-9 rounded border border-[#e5e5e5] px-4 text-[#333] hover:bg-[#f5f5f5]"
          >
            다시 시도
          </button>
        </div>
      ) : current === null ? (
        <RowsSkeleton />
      ) : current.items.length === 0 ? (
        <p className="py-16 text-center text-sm text-[#777]">{EMPTY_TEXT[current.tab]}</p>
      ) : current.tab === "comments" ? (
        <ul className="divide-y divide-[#e5e5e5]">
          {current.items.map((comment) => (
            <li key={comment.id}>
              <Link
                href={ROUTES.communityView(comment.post.id)}
                className="block py-4 hover:bg-[#fafafa]"
              >
                <p className="line-clamp-2 text-[15px] break-keep whitespace-pre-line text-[#222]">
                  {comment.body}
                </p>
                <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[13px] text-[#777]">
                  <span className="truncate">
                    {comment.post.type === "POLL" && <span className="text-primary">투표 · </span>}
                    {comment.post.title}
                  </span>
                  <span aria-hidden>·</span>
                  <span className="shrink-0">
                    {formatRelativeTime(comment.createdAt, current.fetchedAt)}
                  </span>
                </p>
              </Link>
            </li>
          ))}
        </ul>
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
                onBlocked={(blockedId) =>
                  patchPosts((items) => items.filter((item) => item.author.memberId !== blockedId))
                }
                onDeleted={() => patchPosts((items) => items.filter((item) => item.id !== post.id))}
              />
            </li>
          ))}
        </ul>
      )}

      {!failed && current?.hasNext && (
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
              목록을 더 불러오지 못했어요. 다시 눌러 주세요.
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

function RowsSkeleton() {
  return (
    <div aria-label="목록 불러오는 중" className="flex animate-pulse flex-col gap-3 pt-3">
      {[0, 1, 2].map((row) => (
        <div key={row} className="h-20 rounded bg-[#f5f5f5]" />
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-label="목록 불러오는 중" className="animate-pulse">
      <div className="mb-4 h-4 w-20 rounded bg-[#f1f1f1]" />
      <div className="mb-6 h-7 w-48 rounded bg-[#f1f1f1]" />
      <div className="h-24 rounded bg-[#f5f5f5]" />
    </div>
  );
}
