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

/** 내 글 삭제 확인 창. 삭제는 되돌릴 수 없다. */
export function DeleteDialog({
  open,
  postId,
  onOpenChange,
  onDeleted,
}: {
  open: boolean;
  postId: number;
  onOpenChange: (open: boolean) => void;
  onDeleted: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await communityApi.deletePost(postId);
      onDeleted();
    } catch {
      setError("삭제하지 못했어요. 잠시 후 다시 시도해 주세요.");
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
          <DialogTitle>글을 삭제할까요?</DialogTitle>
          <DialogDescription>삭제한 글은 되돌릴 수 없어요.</DialogDescription>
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
            {pending ? "삭제 중…" : "삭제"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
