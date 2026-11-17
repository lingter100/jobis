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

/** 글 목록 한 줄. 피드·사용자별 작성 글·주제별 목록이 같이 쓴다. */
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
    <article className={isFirst ? "py-4" : "py-5"}>
      <div className="flex items-start gap-3">
        <Link href={href} className="block min-w-0 flex-1">
          <h3 className="mb-1.5 line-clamp-2 text-[15px] font-semibold break-keep text-[#1c1d22]">
            {post.type === "POLL" && (
              <>
                <span className="text-primary">투표</span> ·{" "}
              </>
            )}
            {post.title}
          </h3>
          <p className="line-clamp-2 text-[13px] leading-6 whitespace-pre-line text-[#5c5e68]">
            {post.bodyPreview}
          </p>
        </Link>
        <ContentMenu
          target={{ type: "POST", id: post.id }}
          author={post.author}
          onDeleted={onDeleted}
        />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
          <AuthorMenu author={post.author} signedIn={signedIn} onBlocked={onBlocked} />
          {post.topic && <TopicLink topic={post.topic} signedIn={signedIn} />}
          <span className="shrink-0 text-[13px] text-[#5c5e68]">
            · <time dateTime={post.createdAt}>{formatRelativeTime(post.createdAt, now)}</time>
          </span>
        </div>
        <div className="ml-auto flex items-center gap-1 text-sm text-[#5c5e68]">
          <LikeButton
            postId={post.id}
            liked={post.likedByMe}
            likeCount={post.likeCount}
            signedIn={signedIn}
            onChange={onLikeChange}
            className="-ml-2"
          />
          <Link href={href} className="flex h-9 items-center gap-1.5 px-2 hover:text-[#5c5e68]">
            <MessageSquareMore aria-hidden className="size-5 text-[#8a8c95]" />
            <span className="sr-only">댓글</span>
            {post.commentCount.toLocaleString("ko-KR")}
          </Link>
          <span className="flex h-9 items-center gap-1.5 px-2">
            <Eye aria-hidden className="size-5 text-[#8a8c95]" />
            <span className="sr-only">조회수</span>
            {post.viewCount.toLocaleString("ko-KR")}
          </span>
        </div>
      </div>
    </article>
  );
}
