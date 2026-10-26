"use client";

import { useState } from "react";
import { Check } from "lucide-react";

import { CommunityApiError, communityApi } from "@/features/community/api";
import type { CommunityPoll } from "@/features/community/types";
import { cn } from "@/lib/utils";

/** 투표 참여 전에는 선택지, 참여 후에는 선택지별 결과를 보여준다. 1인 1표이고 바꿀 수 없다. */
export function PollBox({
  postId,
  poll,
  onChange,
}: {
  postId: number;
  poll: CommunityPoll;
  onChange: (poll: CommunityPoll) => void;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const voted = poll.myOptionId !== null;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected === null || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      onChange(await communityApi.vote(postId, selected));
    } catch (caught) {
      if (caught instanceof CommunityApiError && caught.code === "ALREADY_VOTED") {
        // 다른 창에서 이미 투표했으면 그 결과를 보여준다.
        onChange(await communityApi.getPoll(postId).catch(() => poll));
        return;
      }
      setError("투표하지 못했어요. 잠시 후 다시 시도해 주세요.");
    } finally {
      setSubmitting(false);
    }
  }

  if (voted) {
    const total = poll.totalVotes ?? 0;
    return (
      <section aria-label="투표 결과" className="rounded-lg border border-[#e5e5e5] p-4">
        <ul className="flex flex-col gap-2">
          {poll.options.map((option) => {
            const count = option.voteCount ?? 0;
            const percent = total > 0 ? Math.round((count / total) * 100) : 0;
            const mine = option.id === poll.myOptionId;
            return (
              <li
                key={option.id}
                className={cn(
                  "relative overflow-hidden rounded-md border px-3 py-2.5",
                  mine ? "border-primary/50" : "border-[#eee]",
                )}
              >
                <span
                  aria-hidden
                  className={cn("absolute inset-y-0 left-0", mine ? "bg-accent" : "bg-[#f5f5f5]")}
                  style={{ width: `${percent}%` }}
                />
                <span className="relative flex items-center justify-between gap-3 text-sm">
                  <span
                    className={cn(
                      "flex items-center gap-1.5",
                      mine && "font-semibold text-primary",
                    )}
                  >
                    {mine && <Check aria-hidden className="size-4" />}
                    {option.label}
                    {mine && <span className="sr-only">(내 선택)</span>}
                  </span>
                  <span className="shrink-0 text-[#555]">
                    {percent}% · {count.toLocaleString("ko-KR")}표
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        <p className="mt-3 text-[13px] text-[#777]">{total.toLocaleString("ko-KR")}명 참여</p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} className="rounded-lg border border-[#e5e5e5] p-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">선택지</legend>
        {poll.options.map((option) => (
          <label
            key={option.id}
            className={cn(
              "flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm",
              selected === option.id
                ? "border-primary/50 bg-accent"
                : "border-[#eee] hover:bg-[#fafafa]",
            )}
          >
            <input
              type="radio"
              name={`poll-${postId}`}
              value={option.id}
              checked={selected === option.id}
              onChange={() => setSelected(option.id)}
              className="accent-primary"
            />
            {option.label}
          </label>
        ))}
      </fieldset>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-[13px] text-[#777]">
          투표하면 결과를 볼 수 있어요. 투표는 바꿀 수 없어요.
        </p>
        <button
          type="submit"
          disabled={selected === null || submitting}
          className="h-9 shrink-0 rounded bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-50"
        >
          {submitting ? "투표 중…" : "투표하기"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}
