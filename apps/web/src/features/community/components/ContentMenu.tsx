"use client";

import { useState } from "react";
import { DropdownMenu } from "radix-ui";
import { MoreHorizontal } from "lucide-react";

import { useAuth } from "@/features/auth/components/AuthProvider";
import { DeleteDialog } from "@/features/community/components/DeleteDialog";
import { ReportDialog } from "@/features/community/components/ReportDialog";
import type { CommunityAuthor, CommunityReportTargetType } from "@/features/community/types";

type ContentMenuProps = {
  /** 글 또는 댓글 */
  target: { type: Extract<CommunityReportTargetType, "POST" | "COMMENT">; id: number };
  author: CommunityAuthor;
  /** 내 글을 삭제하면 목록에서 지우거나 목록으로 이동하는 데 쓴다. 없으면 삭제 메뉴를 보여 주지 않는다. */
  onDeleted?: () => void;
};

const itemClass =
  "flex h-9 cursor-pointer items-center rounded px-3 text-sm text-[#333] outline-none select-none data-[highlighted]:bg-[#f5f5f5]";

/**
 * 글·댓글의 ··· 메뉴. 남의 글·댓글은 신고, 내 글은 삭제만 있다. 내 댓글과 비로그인에는 보이지 않는다.
 * 사용자 차단·신고는 작성자 가명 메뉴(AuthorMenu)에서 한다.
 */
export function ContentMenu({ target, author, onDeleted }: ContentMenuProps) {
  const { status, user } = useAuth();
  const [dialogOpen, setDialogOpen] = useState(false);

  if (status !== "authenticated" || !user) return null;

  const mine = user.id === author.memberId;
  if (mine && (target.type !== "POST" || !onDeleted)) return null;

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
            <DropdownMenu.Item className={itemClass} onSelect={() => setDialogOpen(true)}>
              {mine ? "삭제" : `${targetLabel} 신고하기`}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {mine && onDeleted ? (
        <DeleteDialog
          open={dialogOpen}
          postId={target.id}
          onOpenChange={setDialogOpen}
          onDeleted={() => {
            setDialogOpen(false);
            onDeleted();
          }}
        />
      ) : (
        <ReportDialog
          open={dialogOpen}
          targetType={target.type}
          targetId={target.id}
          authorNickname={author.nickname}
          onOpenChange={setDialogOpen}
        />
      )}
    </>
  );
}
