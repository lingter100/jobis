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
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="h-10 rounded border border-[#e5e5e5] px-5 text-sm text-[#333] hover:bg-[#f5f5f5]"
          >
            취소
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className="h-10 rounded bg-[#333] px-5 text-sm font-semibold text-white hover:bg-[#222] disabled:opacity-60"
          >
            {pending ? "차단 중…" : "차단"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
