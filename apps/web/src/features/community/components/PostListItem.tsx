"use client";

import Link from "next/link";
import { Eye, MessageSquareMore } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { AuthorMenu } from "@/features/community/components/AuthorMenu";
import { ContentMenu } from "@/features/community/components/ContentMenu";
import { LikeButton } from "@/features/community/components/LikeButton";
import { TopicLink } from "@/features/community/components/TopicLink";
import { formatRelativeTime } from "@/features/community/format-time";
import type { CommunityLikeState, CommunityPostSummary } from "@/features/community/types";

/** 글 목록 한 줄. 피드·사용자별 작성 글·주제별 목록이 같이 쓴다. 머리 줄은 "가명 > 주제 · 시각"이다. */
export function PostListItem({
  post,
  isFirst,
  signedIn,
  now,
  onLikeChange,
  onBlocked,
  onDeleted,
}: {
  post: CommunityPostSummary;
  isFirst: boolean;
  signedIn: boolean;
  now: number;
  onLikeChange: (state: CommunityLikeState) => void;
  onBlocked: (memberId: number) => void;
  /** 내 글을 삭제하면 목록에서 지운다. */
  onDeleted: () => void;
}) {
  // 비로그인은 글을 누르면 로그인 화면으로 이동한다.
  const href = signedIn ? ROUTES.communityView(post.id) : ROUTES.auth;
  return (
    <article className={isFirst ? "pt-2 pb-[22px]" : "pt-8 pb-[22px]"}>
      <header className="mb-3 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
          <AuthorMenu author={post.author} signedIn={signedIn} onBlocked={onBlocked} />
          {post.topic && <TopicLink topic={post.topic} signedIn={signedIn} />}
          <span className="shrink-0 text-[13px] text-[#777]">
            · <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt, now)}</time>
          </span>
        </div>
        <ContentMenu
          target={{ type: "POST", id: post.id }}
          author={post.author}
          onDeleted={onDeleted}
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
