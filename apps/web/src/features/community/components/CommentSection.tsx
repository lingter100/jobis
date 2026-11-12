"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { Textarea } from "@/components/ui/textarea";
import { ROUTES } from "@/constants/routes";
import { CommunityApiError, communityApi } from "@/features/community/api";
import { AuthorMenu } from "@/features/community/components/AuthorMenu";
import { ContentMenu } from "@/features/community/components/ContentMenu";
import { COMMUNITY_LIMITS } from "@/features/community/constants";
import { formatRelativeTime } from "@/features/community/format-time";
import type { CommunityComment } from "@/features/community/types";

type CommentsState = {
  postId: number;
  items: CommunityComment[];
  page: number;
  hasNext: boolean;
  fetchedAt: number;
};

/** id 순서가 작성 순서다. 더 보기와 새 댓글이 섞여도 순서·중복을 맞춘다. */
function mergeComments(current: CommunityComment[], incoming: CommunityComment[]) {
  const byId = new Map(current.map((comment) => [comment.id, comment]));
  incoming.forEach((comment) => byId.set(comment.id, comment));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** 댓글 목록(오래된 순)과 입력. 댓글은 작성만 가능하고 수정·삭제는 없다. */
export function CommentSection({
  postId,
  commentCount,
  onCreated,
}: {
  postId: number;
  commentCount: number;
  onCreated: () => void;
}) {
  const router = useRouter();
  const [comments, setComments] = useState<CommentsState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [body, setBody] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    communityApi.getComments(postId, 0).then(
      (page) => {
        if (!active) return;
        setComments({
          postId,
          items: page.items,
          page: 0,
          hasNext: page.hasNext,
          fetchedAt: Date.now(),
        });
        setLoadFailed(false);
      },
      () => {
        if (active) setLoadFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [postId]);

  const current = comments?.postId === postId ? comments : null;

  async function loadMore() {
    if (!current || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await communityApi.getComments(postId, current.page + 1);
      setComments((prev) =>
        prev && prev.postId === postId
          ? {
              ...prev,
              items: mergeComments(prev.items, next.items),
              page: next.page,
              hasNext: next.hasNext,
            }
          : prev,
      );
    } catch {
      setLoadFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = body.trim();
    if (!trimmed) {
      setError("댓글을 입력해 주세요.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await communityApi.createComment(postId, trimmed);
      setComments((prev) =>
        prev && prev.postId === postId
          ? { ...prev, items: mergeComments(prev.items, [created]) }
          : prev,
      );
      setBody("");
      onCreated();
    } catch (caught) {
      if (caught instanceof CommunityApiError && caught.details.body) {
        setError(caught.details.body);
      } else if (caught instanceof CommunityApiError && caught.status === 429) {
        // 도배 방지(작성 간격·하루 한도·같은 댓글 반복). 서버 안내 문구를 그대로 보여 준다.
        setError(caught.message);
      } else {
        setError("댓글을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="community-comments-title"
      className="mt-8 border-t border-[#ececea] pt-6"
    >
      <h2 id="community-comments-title" className="mb-4 text-[13px] font-semibold text-[#5c5e68]">
        댓글 {commentCount.toLocaleString("ko-KR")}
      </h2>

      <form onSubmit={submit} className="mb-6 flex flex-col gap-2">
        <label htmlFor="community-comment" className="sr-only">
          댓글 입력
        </label>
        <Textarea
          id="community-comment"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={COMMUNITY_LIMITS.commentMax}
          placeholder="댓글을 남겨 보세요. 등록한 댓글은 수정하거나 삭제할 수 없어요."
          aria-invalid={Boolean(error)}
          className="[field-sizing:fixed] min-h-20 resize-y"
        />
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[#8a8c95]">
            {body.length.toLocaleString("ko-KR")}/
            {COMMUNITY_LIMITS.commentMax.toLocaleString("ko-KR")}
          </span>
          <button
            type="submit"
            disabled={submitting}
            className="h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
          >
            {submitting ? "등록 중…" : "등록"}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-sm text-[#b0452f]">
            {error}
          </p>
        )}
      </form>

      {current === null && !loadFailed && (
        <div aria-label="댓글 불러오는 중" className="h-16 animate-pulse rounded bg-[#f6f6f4]" />
      )}
      {loadFailed && <p className="text-sm text-[#8a8c95]">댓글을 불러오지 못했어요.</p>}
      {current && current.items.length === 0 && (
        <p className="py-6 text-center text-sm text-[#8a8c95]">첫 댓글을 남겨 보세요.</p>
      )}
      {current && current.items.length > 0 && (
        <ul className="divide-y divide-[#f0f0ee]">
          {current.items.map((comment) => (
            <li key={comment.id} className="py-4">
              <div className="mb-1.5 flex items-center gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
                  {/* 댓글 작성자를 차단하면 글 상세를 떠나 목록으로 돌아간다. */}
                  <AuthorMenu
                    author={comment.author}
                    signedIn
                    onBlocked={() => router.replace(ROUTES.community)}
                  />
                  <span className="shrink-0 text-[13px] text-[#8a8c95]">
                    ·{" "}
                    <time dateTime={comment.createdAt}>
                      {formatRelativeTime(comment.createdAt, current.fetchedAt)}
                    </time>
                  </span>
                </div>
                <ContentMenu target={{ type: "COMMENT", id: comment.id }} author={comment.author} />
              </div>
              <p className="text-sm leading-6 break-words whitespace-pre-line text-[#1c1d22]">
                {comment.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      {current?.hasNext && (
        <button
          type="button"
          onClick={loadMore}
          disabled={loadingMore}
          className="mt-2 h-9 w-full rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4] disabled:text-[#8a8c95]"
        >
          {loadingMore ? "불러오는 중…" : "댓글 더 보기"}
        </button>
      )}
    </section>
  );
}
