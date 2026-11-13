"use client";

import { useState } from "react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { BlockDialog } from "@/features/community/components/BlockDialog";
import { ReportDialog } from "@/features/community/components/ReportDialog";
import type { CommunityAuthor } from "@/features/community/types";
import { cn } from "@/lib/utils";

type OpenDialog = "block" | "report" | null;

const nameClass = "truncate font-semibold text-[#1c1d22] hover:underline";

const itemClass =
  "flex h-9 cursor-pointer items-center rounded px-3 text-sm text-[#1c1d22] outline-none select-none data-[highlighted]:bg-[#f6f6f4]";

/**
 * 작성자 가명 메뉴: 작성한 글 보기, 차단하기, 신고하기.
 * 비로그인은 로그인 화면으로, 내 가명은 메뉴 없이 내가 쓴 글 목록으로 바로 간다.
 * 탈퇴한 사용자는 메뉴와 링크 없이 글자만 보여 준다.
 */
export function AuthorMenu({
  author,
  signedIn,
  onBlocked,
  className,
}: {
  author: CommunityAuthor;
  signedIn: boolean;
  /** 차단에 성공하면 화면에서 그 사용자의 글·댓글을 지우거나 목록으로 이동하는 데 쓴다. */
  onBlocked: (memberId: number) => void;
  className?: string;
}) {
  const { user } = useAuth();
  const [dialog, setDialog] = useState<OpenDialog>(null);

  if (author.withdrawn) {
    return (
      <span className={cn("truncate font-semibold text-[#8a8c95]", className)}>
        {author.nickname}
      </span>
    );
  }

  if (!signedIn || !user || user.id === author.memberId) {
    return (
      <Link
        href={signedIn ? ROUTES.communityMember(author.memberId) : ROUTES.auth}
        className={cn(nameClass, className)}
      >
        {author.nickname}
      </Link>
    );
  }

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`${author.nickname} 메뉴`}
            className={cn(nameClass, "min-w-0 text-left", className)}
          >
            {author.nickname}
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-50 min-w-40 rounded-md border border-[#ececea] bg-white p-1"
          >
            <DropdownMenu.Item className={itemClass} asChild>
              <Link href={ROUTES.communityMember(author.memberId)}>작성한 글 보기</Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("block")}>
              차단하기
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => setDialog("report")}>
              신고하기
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <BlockDialog
        open={dialog === "block"}
        author={author}
        onOpenChange={(open) => !open && setDialog(null)}
        onBlocked={() => {
          setDialog(null);
          onBlocked(author.memberId);
        }}
      />
      <ReportDialog
        open={dialog === "report"}
        targetType="MEMBER"
        targetId={author.memberId}
        authorNickname={author.nickname}
        onOpenChange={(open) => !open && setDialog(null)}
      />
    </>
  );
}
