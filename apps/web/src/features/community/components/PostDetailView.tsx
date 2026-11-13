"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Eye, MessageSquareMore } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { CommunityApiError, communityApi } from "@/features/community/api";
import { AuthorMenu } from "@/features/community/components/AuthorMenu";
import { CommentSection } from "@/features/community/components/CommentSection";
import { ContentMenu } from "@/features/community/components/ContentMenu";
import { LikeButton } from "@/features/community/components/LikeButton";
import { PollBox } from "@/features/community/components/PollBox";
import { TopicLink } from "@/features/community/components/TopicLink";
import { formatRelativeTime } from "@/features/community/format-time";
import type { CommunityPostDetail } from "@/features/community/types";

type DetailState =
  | { status: "ready"; post: CommunityPostDetail; fetchedAt: number }
  | { status: "notFound"; postId: number }
  | { status: "error"; postId: number };

function parsePostId(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/** 글 상세(/community/view/?id=). 로그인 사용자만 볼 수 있고 열 때마다 조회 수가 오른다. */
export function PostDetailView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const postId = parsePostId(searchParams.get("id"));
  const { status: authStatus } = useAuth();
  const [detail, setDetail] = useState<DetailState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  // 개발 모드(StrictMode)에서 effect가 두 번 실행돼 조회 수가 두 번 오르지 않도록 같은 요청은 한 번만 보낸다.
  const requested = useRef<string | null>(null);

  useEffect(() => {
    if (postId === null || authStatus !== "authenticated") return;
    const key = `${postId}:${reloadKey}`;
    if (requested.current === key) return;
    requested.current = key;
    communityApi.getPost(postId).then(
      (post) => setDetail({ status: "ready", post, fetchedAt: Date.now() }),
      (error: unknown) =>
        setDetail(
          error instanceof CommunityApiError && error.status === 404
            ? { status: "notFound", postId }
            : { status: "error", postId },
        ),
    );
  }, [postId, authStatus, reloadKey]);

  if (postId === null) return <NotFound />;

  if (authStatus === "loading") return <DetailSkeleton />;

  if (authStatus !== "authenticated") {
    return (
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
    );
  }

  const current =
    detail && (detail.status === "ready" ? detail.post.id : detail.postId) === postId
      ? detail
      : null;

  if (current === null) return <DetailSkeleton />;
  if (current.status === "notFound") return <NotFound />;
  if (current.status === "error") {
    return (
      <div className="py-16 text-center text-sm text-[#5c5e68]">
        <p>글을 불러오지 못했어요.</p>
        <button
          type="button"
          onClick={() => {
            setDetail(null);
            setReloadKey((key) => key + 1);
          }}
          className="mt-3 h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          다시 시도
        </button>
      </div>
    );
  }

  const { post, fetchedAt } = current;
  const updatePost = (patch: Partial<CommunityPostDetail>) =>
    setDetail((prev) =>
      prev?.status === "ready" ? { ...prev, post: { ...prev.post, ...patch } } : prev,
    );

  return (
    <article>
      <BackLink />
      <header className="mt-4 mb-4 border-b border-[#f0f0ee] pb-4">
        <div className="mb-2 flex items-center gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
            {/* 작성자를 차단하면 이 글은 더 볼 수 없으므로 목록으로 돌아간다. */}
            <AuthorMenu
              author={post.author}
              signedIn
              onBlocked={() => router.replace(ROUTES.community)}
            />
            {post.topic && <TopicLink topic={post.topic} signedIn />}
            <span className="shrink-0 text-[13px] text-[#5c5e68]">
              ·{" "}
              <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt, fetchedAt)}</time>
            </span>
          </div>
          {/* 내 글을 삭제하면 목록으로 돌아간다. */}
          <ContentMenu
            target={{ type: "POST", id: post.id }}
            author={post.author}
            onDeleted={() => router.replace(ROUTES.community)}
          />
        </div>
        <h2 className="text-[17px] font-semibold tracking-[-0.01em] break-keep text-[#1c1d22]">
          {post.type === "POLL" && (
            <>
              <span className="text-primary">투표</span> ·{" "}
            </>
          )}
          {post.title}
        </h2>
      </header>

      {post.body && (
        <p className="mb-5 text-sm leading-7 break-words whitespace-pre-line text-[#1c1d22]">
          {post.body}
        </p>
      )}

      {post.poll && (
        <div className="mb-5">
          <PollBox postId={post.id} poll={post.poll} onChange={(poll) => updatePost({ poll })} />
        </div>
      )}

      <div className="flex items-center gap-1 text-sm text-[#5c5e68]">
        <LikeButton
          postId={post.id}
          liked={post.likedByMe}
          likeCount={post.likeCount}
          signedIn
          onChange={(state) => updatePost({ likedByMe: state.liked, likeCount: state.likeCount })}
          className="-ml-2"
        />
        <span className="flex h-9 items-center gap-1.5 px-2">
          <MessageSquareMore aria-hidden className="size-5 text-[#8a8c95]" />
          <span className="sr-only">댓글</span>
          {post.commentCount.toLocaleString("ko-KR")}
        </span>
        <span className="flex h-9 items-center gap-1.5 px-2">
          <Eye aria-hidden className="size-5 text-[#8a8c95]" />
          <span className="sr-only">조회수</span>
          {post.viewCount.toLocaleString("ko-KR")}
        </span>
      </div>

      <CommentSection
        postId={post.id}
        commentCount={post.commentCount}
        onCreated={() => updatePost({ commentCount: post.commentCount + 1 })}
      />
    </article>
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

function NotFound() {
  return (
    <div>
      <BackLink />
      <p className="py-16 text-center text-sm text-[#5c5e68]">글을 찾을 수 없어요.</p>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div aria-label="글 불러오는 중" className="animate-pulse">
      <div className="mb-4 h-4 w-20 rounded bg-[#f1f1ee]" />
      <div className="mb-3 h-4 w-32 rounded bg-[#f1f1ee]" />
      <div className="mb-5 h-7 w-3/4 rounded bg-[#f1f1ee]" />
      <div className="h-32 rounded bg-[#f6f6f4]" />
    </div>
  );
}
