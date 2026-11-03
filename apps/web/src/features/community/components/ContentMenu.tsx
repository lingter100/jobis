"use client";

import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { MoreHorizontal } from "lucide-react";

import { useAuth } from "@/features/auth/components/AuthProvider";
import { ReportDialog } from "@/features/community/components/ReportDialog";
import type { CommunityAuthor, CommunityReportTargetType } from "@/features/community/types";

type ContentMenuProps = {
  /** 글 또는 댓글 */
  target: { type: Extract<CommunityReportTargetType, "POST" | "COMMENT">; id: number };
  author: CommunityAuthor;
};

const itemClass =
  "flex h-9 cursor-pointer items-center rounded px-3 text-sm text-[#333] outline-none select-none data-[highlighted]:bg-[#f5f5f5]";

/**
 * 글·댓글의 ··· 메뉴: 글(댓글) 신고. 비로그인이거나 내 글·댓글이면 보이지 않는다.
 * 사용자 차단·신고는 작성자 가명 메뉴(AuthorMenu)에서 한다.
 */
export function ContentMenu({ target, author }: ContentMenuProps) {
  const { status, user } = useAuth();
  const [reportOpen, setReportOpen] = useState(false);

  if (status !== "authenticated" || !user || user.id === author.memberId) return null;

  const targetLabel = target.type === "POST" ? "글" : "댓글";

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`${targetLabel} 메뉴`}
            className="grid size-8 shrink-0 place-items-center rounded text-[#999] hover:bg-[#f5f5f5] data-[state=open]:bg-[#f5f5f5]"
          >
            <MoreHorizontal aria-hidden className="size-5" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={4}
            className="z-50 min-w-40 rounded-md border border-[#e5e5e5] bg-white p-1 shadow-md"
          >
            <DropdownMenu.Item className={itemClass} onSelect={() => setReportOpen(true)}>
              {targetLabel} 신고하기
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <ReportDialog
        open={reportOpen}
        targetType={target.type}
        targetId={target.id}
        authorNickname={author.nickname}
        onOpenChange={setReportOpen}
      />
    </>
  );
}
