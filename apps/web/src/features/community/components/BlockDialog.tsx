"use client";

import { useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { communityApi } from "@/features/community/api";
import type { CommunityActiveAuthor } from "@/features/community/types";

/** 차단 확인 창. 차단은 단방향이며 차단 목록에서 해제할 수 있다. */
export function BlockDialog({
  open,
  author,
  onOpenChange,
  onBlocked,
}: {
  open: boolean;
  author: CommunityActiveAuthor;
  onOpenChange: (open: boolean) => void;
  onBlocked: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await communityApi.block(author.memberId);
      onBlocked();
    } catch {
      setError("차단하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setError(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{author.nickname}님을 차단할까요?</DialogTitle>
          <DialogDescription>
            차단하면 이 사용자의 글과 댓글이 보이지 않아요. 상대에게는 알리지 않으며, 차단 목록에서
            언제든 해제할 수 있어요.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-[#b0452f]">
            {error}
          </p>
        )}
        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
          >
            취소
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className="h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          >
            {pending ? "차단 중…" : "차단"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
