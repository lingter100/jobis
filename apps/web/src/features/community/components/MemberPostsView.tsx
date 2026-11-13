"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { CommunityApiError, communityApi } from "@/features/community/api";
import { PostListItem } from "@/features/community/components/PostListItem";
import type { CommunityLikeState, CommunityMemberPosts } from "@/features/community/types";

type ViewState =
  | { status: "ready"; memberId: number; data: CommunityMemberPosts; fetchedAt: number }
  | { status: "notFound"; memberId: number }
  | { status: "error"; memberId: number };

function parseMemberId(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/** 사용자별 작성 글(/community/member/?id=). 가명만 보여주고, 차단한 사용자면 해제를 안내한다. */
export function MemberPostsView() {
  const searchParams = useSearchParams();
  const memberId = parseMemberId(searchParams.get("id"));
  const { status: authStatus } = useAuth();
  const [view, setView] = useState<ViewState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [unblocking, setUnblocking] = useState(false);

  useEffect(() => {
    if (memberId === null || authStatus !== "authenticated") return;
    let active = true;
    communityApi.getMemberPosts(memberId, 0).then(
      (data) => {
        if (active) setView({ status: "ready", memberId, data, fetchedAt: Date.now() });
      },
      (error: unknown) => {
        if (!active) return;
        setView(
          error instanceof CommunityApiError && error.status === 404
            ? { status: "notFound", memberId }
            : { status: "error", memberId },
        );
      },
    );
    return () => {
      active = false;
    };
  }, [memberId, authStatus, reloadKey]);

  if (memberId === null) return <Message text="사용자를 찾을 수 없어요." />;
  if (authStatus === "loading") return <ListSkeleton />;
  if (authStatus !== "authenticated") {
    return (
      <div>
        <BackLink />
        <div className="py-16 text-center">
          <p className="text-[15px] font-semibold text-[#1c1d22]">
            로그인 후 모든 게시글을 읽을 수 있어요!
          </p>
          <Link
            href={ROUTES.auth}
            className="mt-4 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            로그인
          </Link>
        </div>
      </div>
    );
  }

  const current = view?.memberId === memberId ? view : null;
  if (current === null) return <ListSkeleton />;
  if (current.status === "notFound") return <Message text="사용자를 찾을 수 없어요." />;
  if (current.status === "error") {
    return (
      <div>
        <BackLink />
        <div className="py-16 text-center text-sm text-[#5c5e68]">
          <p>글 목록을 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => {
              setView(null);
              setReloadKey((key) => key + 1);
            }}
            className="mt-3 h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            다시 시도
          </button>
        </div>
      </div>
    );
  }

  const { data, fetchedAt } = current;
  const targetId = memberId;

  function patchData(patch: (data: CommunityMemberPosts) => CommunityMemberPosts) {
    setView((prev) =>
      prev?.status === "ready" && prev.memberId === targetId
        ? { ...prev, data: patch(prev.data) }
        : prev,
    );
  }

  function updateLike(postId: number, state: CommunityLikeState) {
    patchData((prev) => ({
      ...prev,
      items: prev.items.map((post) =>
        post.id === postId ? { ...post, likedByMe: state.liked, likeCount: state.likeCount } : post,
      ),
    }));
  }

  async function loadMore() {
    if (loadingMore) return;
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const next = await communityApi.getMemberPosts(targetId, data.page + 1);
      patchData((prev) => {
        const seen = new Set(prev.items.map((post) => post.id));
        return {
          ...next,
          items: [...prev.items, ...next.items.filter((post) => !seen.has(post.id))],
        };
      });
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  async function unblock() {
    if (unblocking) return;
    setUnblocking(true);
    try {
      await communityApi.unblock(targetId);
      setView(null);
      setReloadKey((key) => key + 1);
    } finally {
      setUnblocking(false);
    }
  }

  return (
    <div>
      <BackLink />
      <h2 className="mt-4 mb-6 text-[15px] font-semibold break-keep text-[#1c1d22]">
        {data.member.nickname}님의 글
      </h2>

      {data.blocked ? (
        <div className="py-16 text-center">
          <p className="text-[15px] font-semibold text-[#1c1d22]">차단한 사용자예요.</p>
          <p className="mt-1 text-sm text-[#5c5e68]">
            차단을 해제하면 이 사용자의 글을 볼 수 있어요.
          </p>
          <button
            type="button"
            onClick={unblock}
            disabled={unblocking}
            className="mt-4 h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:text-[#8a8c95]"
          >
            {unblocking ? "해제 중…" : "차단 해제"}
          </button>
        </div>
      ) : data.items.length === 0 ? (
        <p className="py-16 text-center text-sm text-[#5c5e68]">아직 쓴 글이 없어요.</p>
      ) : (
        <ul className="divide-y divide-[#ececea]">
          {data.items.map((post, index) => (
            <li key={post.id}>
              <PostListItem
                post={post}
                isFirst={index === 0}
                signedIn
                now={fetchedAt}
                onLikeChange={(state) => updateLike(post.id, state)}
                // 이 화면의 글은 모두 같은 작성자다. 차단하면 차단 안내로 바꾼다.
                onBlocked={() =>
                  patchData((prev) => ({ ...prev, items: [], hasNext: false, blocked: true }))
                }
                onDeleted={() =>
                  patchData((prev) => ({
                    ...prev,
                    items: prev.items.filter((item) => item.id !== post.id),
                  }))
                }
              />
            </li>
          ))}
        </ul>
      )}

      {!data.blocked && data.hasNext && (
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

function BackLink() {
  return (
    <Link
      href={ROUTES.community}
      className="inline-flex items-center gap-0.5 text-sm text-[#5c5e68] hover:text-[#1c1d22]"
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
      <p className="py-16 text-center text-sm text-[#5c5e68]">{text}</p>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-label="글 목록 불러오는 중" className="animate-pulse">
      <div className="mb-4 h-4 w-20 rounded bg-[#f1f1ee]" />
      <div className="mb-6 h-7 w-48 rounded bg-[#f1f1ee]" />
      <div className="h-24 rounded bg-[#f6f6f4]" />
    </div>
  );
}
