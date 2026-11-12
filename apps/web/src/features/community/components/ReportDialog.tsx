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
import { Textarea } from "@/components/ui/textarea";
import { CommunityApiError, communityApi } from "@/features/community/api";
import {
  COMMUNITY_REPORT_REASON_MAX,
  COMMUNITY_REPORT_REASONS,
} from "@/features/community/constants";
import type { CommunityReportTargetType } from "@/features/community/types";
import { cn } from "@/lib/utils";

type ReasonCategory = (typeof COMMUNITY_REPORT_REASONS)[number];

const TARGET_LABEL: Record<CommunityReportTargetType, string> = {
  POST: "글",
  COMMENT: "댓글",
  MEMBER: "사용자",
};

/** 서버로 보내는 사유는 "[분류] 상세 내용" 한 줄이며 전체 500자 이하다. */
function buildReason(category: ReasonCategory, detail: string) {
  const prefix = `[${category}]`;
  const trimmed = detail.trim();
  return trimmed ? `${prefix} ${trimmed}` : prefix;
}

/** 신고 창: 사유 분류 선택 + 상세 내용. "기타"는 상세 내용이 필수다. */
export function ReportDialog({
  open,
  targetType,
  targetId,
  authorNickname,
  onOpenChange,
}: {
  open: boolean;
  targetType: CommunityReportTargetType;
  targetId: number;
  authorNickname: string;
  onOpenChange: (open: boolean) => void;
}) {
  const [category, setCategory] = useState<ReasonCategory | null>(null);
  const [detail, setDetail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // 상세 내용 입력 한도: 전체 500자에서 "[분류] " 길이를 뺀 만큼
  const detailMax = COMMUNITY_REPORT_REASON_MAX - (category ? category.length + 3 : 12);
  const label = TARGET_LABEL[targetType];

  function reset() {
    setCategory(null);
    setDetail("");
    setError(null);
    setDone(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!category) {
      setError("신고 사유를 골라 주세요.");
      return;
    }
    if (category === "기타" && !detail.trim()) {
      setError("기타 사유는 내용을 적어 주세요.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      await communityApi.report({ targetType, targetId, reason: buildReason(category, detail) });
      setDone(true);
    } catch (caught) {
      if (caught instanceof CommunityApiError && caught.code === "ALREADY_REPORTED") {
        setError(
          targetType === "MEMBER" ? "이미 신고한 사용자예요." : `이미 신고한 ${label}이에요.`,
        );
      } else {
        setError("신고하지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-md">
        {done ? (
          <>
            <DialogHeader>
              <DialogTitle>신고가 접수됐어요</DialogTitle>
              <DialogDescription>운영진이 확인한 뒤 필요한 조치를 할게요.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <button
                type="button"
                onClick={() => {
                  reset();
                  onOpenChange(false);
                }}
                className="h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
              >
                확인
              </button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{label} 신고하기</DialogTitle>
              <DialogDescription>
                {targetType === "MEMBER"
                  ? `${authorNickname}님을 신고하는 이유를 알려 주세요.`
                  : `${authorNickname}님의 ${label}을 신고하는 이유를 알려 주세요.`}
              </DialogDescription>
            </DialogHeader>

            <fieldset className="flex flex-col gap-1.5">
              <legend className="sr-only">신고 사유</legend>
              {COMMUNITY_REPORT_REASONS.map((reason) => (
                <label
                  key={reason}
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm",
                    category === reason
                      ? "border-[#1c1d22] bg-[#f6f6f4]"
                      : "border-[#ececea] hover:bg-[#f6f6f4]",
                  )}
                >
                  <input
                    type="radio"
                    name="community-report-reason"
                    value={reason}
                    checked={category === reason}
                    onChange={() => {
                      setCategory(reason);
                      setError(null);
                    }}
                    className="accent-primary"
                  />
                  {reason}
                </label>
              ))}
            </fieldset>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="community-report-detail" className="text-sm text-[#5c5e68]">
                상세 내용 {category === "기타" ? "(필수)" : "(선택)"}
              </label>
              <Textarea
                id="community-report-detail"
                value={detail}
                onChange={(event) => setDetail(event.target.value.slice(0, detailMax))}
                maxLength={detailMax}
                placeholder="어떤 점이 문제인지 적어 주세요."
                className="[field-sizing:fixed] min-h-20 resize-y"
              />
              <span className="self-end text-xs text-[#8a8c95]">
                {detail.length}/{detailMax}
              </span>
            </div>

            {error && (
              <p role="alert" className="text-sm text-[#b0452f]">
                {error}
              </p>
            )}

            <DialogFooter>
              <button
                type="button"
                onClick={() => {
                  reset();
                  onOpenChange(false);
                }}
                className="h-9 rounded-md border border-[#d8d8d4] px-4 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={pending}
                className="h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
              >
                {pending ? "신고 중…" : "신고"}
              </button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
