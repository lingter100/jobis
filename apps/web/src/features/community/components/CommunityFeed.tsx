"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowDownWideNarrow,
  Bot,
  ChevronRight,
  Eye,
  Heart,
  MessageSquareMore,
  MessagesSquare,
  MoreHorizontal,
  Pencil,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import {
  MOCK_COMMUNITY_POSTS,
  MOCK_PERSONAS,
  type CommunityPost,
} from "@/features/community/mocks/community";

/** 글 상세·작성·페르소나 화면이 생기기 전까지 연결 대상 */
const PENDING_HREF = ROUTES.comingSoon;

type SortOption = "인기순" | "최신순";

/** 커뮤니티 본문: 글쓰기 입력, 페르소나, 정렬, 글 목록 */
export function CommunityFeed() {
  const [sort, setSort] = useState<SortOption>("인기순");
  const posts =
    sort === "인기순"
      ? [...MOCK_COMMUNITY_POSTS].sort((a, b) => b.viewCount - a.viewCount)
      : MOCK_COMMUNITY_POSTS;

  return (
    <div className="min-w-0">
      <h1 className="sr-only">잡이스 커뮤니티</h1>
      <Link
        href={PENDING_HREF}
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

      <div className="mb-2">
        <button
          type="button"
          onClick={() => setSort((prev) => (prev === "인기순" ? "최신순" : "인기순"))}
          className="inline-flex min-h-10 items-center gap-2 font-semibold text-[#333]"
        >
          {sort}
          <ArrowDownWideNarrow aria-hidden className="size-4 text-[#999]" />
        </button>
        <output className="sr-only">{sort}으로 정렬됨</output>
      </div>

      <ul className="divide-y divide-[#e5e5e5]">
        {posts.map((post, index) => (
          <li key={post.id}>
            <PostItem post={post} isFirst={index === 0} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function PostItem({ post, isFirst }: { post: CommunityPost; isFirst: boolean }) {
  return (
    <article className={isFirst ? "pt-2 pb-[22px]" : "pt-8 pb-[22px]"}>
      <header className="mb-3 flex items-center gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
          <span className="truncate font-semibold text-[#333]">{post.author}</span>
          {post.chatRoom && (
            <>
              <Bot aria-label="AI 봇" className="size-4 shrink-0 text-primary" />
              <MessagesSquare aria-hidden className="size-3.5 shrink-0 text-[#999]" />
              <span className="truncate font-semibold text-[#555]">{post.chatRoom}</span>
            </>
          )}
          <span className="shrink-0 text-[13px] text-[#777]">
            · <time>{post.createdAgo}</time>
          </span>
        </div>
        <button
          type="button"
          aria-label="더 보기"
          className="grid size-8 shrink-0 place-items-center rounded text-[#999] hover:bg-[#f5f5f5]"
        >
          <MoreHorizontal aria-hidden className="size-5" />
        </button>
      </header>

      <Link href={PENDING_HREF} className="block">
        <h3 className="mb-1.5 line-clamp-2 text-[17px] font-bold break-keep text-[#222] md:text-xl">
          {post.isPoll && (
            <>
              <span className="text-primary">투표</span> ·{" "}
            </>
          )}
          {post.title}
        </h3>
        <p className="line-clamp-6 max-w-[640px] leading-relaxed whitespace-pre-line text-[#333]">
          {post.body}
        </p>
      </Link>

      {post.chatRoom && (
        <Link
          href={PENDING_HREF}
          className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#f3f3f3] px-4 py-1.5 text-sm font-medium text-[#333]"
        >
          {post.chatRoom}
          <span className="font-normal text-[#777]">· 채팅방</span>
        </Link>
      )}

      <div className="mt-3 flex items-center gap-1 text-sm text-[#777]">
        <button
          type="button"
          aria-label="좋아요"
          className="-ml-2 flex h-9 items-center gap-1.5 px-2 active:scale-95 motion-reduce:active:scale-100"
        >
          <Heart aria-hidden className="size-5 fill-[#ccc] text-[#ccc]" />
          {post.likeCount}
        </button>
        <Link href={PENDING_HREF} className="flex h-9 items-center gap-1.5 px-2 hover:text-[#555]">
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
