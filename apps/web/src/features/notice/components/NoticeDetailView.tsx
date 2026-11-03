"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { NoticeApiError, noticeApi, type NoticeDetail } from "@/features/notice/api";
import { formatDateTime } from "@/lib/date";

type DetailState =
  { status: "ready"; notice: NoticeDetail } | { status: "notFound" } | { status: "error" };

function parseId(value: string | null) {
  return value && /^\d+$/.test(value) ? Number(value) : null;
}

/** 공지 상세(/notices/view/?id=). 본문은 일반 텍스트이며 줄바꿈만 살린다. */
export function NoticeDetailView() {
  const noticeId = parseId(useSearchParams().get("id"));
  const [detail, setDetail] = useState<{ id: number; state: DetailState } | null>(null);

  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (noticeId === null) return;
    let active = true;
    noticeApi.get(noticeId).then(
      (notice) => active && setDetail({ id: noticeId, state: { status: "ready", notice } }),
      (error: unknown) =>
        active &&
        setDetail({
          id: noticeId,
          state:
            error instanceof NoticeApiError && error.status === 404
              ? { status: "notFound" }
              : { status: "error" },
        }),
    );
    return () => {
      active = false;
    };
  }, [noticeId, retry]);

  const state: DetailState | null =
    noticeId === null ? { status: "notFound" } : detail?.id === noticeId ? detail.state : null;

  return (
    <div>
      <Link href={ROUTES.notices} className="inline-flex items-center gap-1 text-sm text-[#666]">
        <ChevronLeft aria-hidden className="size-4" />
        공지사항 목록
      </Link>

      {state === null && (
        <p role="status" className="py-16 text-center text-sm text-[#667085]">
          공지를 불러오는 중입니다…
        </p>
      )}
      {state?.status === "notFound" && (
        <p className="py-16 text-center text-sm text-[#777]">
          찾을 수 없는 공지예요. 내려갔거나 주소가 잘못되었을 수 있어요.
        </p>
      )}
      {state?.status === "error" && (
        <div
          className="rounded-xl border border-[#e1e7ed] bg-[#f8fafc] px-4 py-8 text-center text-sm text-[#526273]"
          role="alert"
        >
          <p>공지를 불러오지 못했어요.</p>
          <button
            type="button"
            onClick={() => {
              setDetail(null);
              setRetry((value) => value + 1);
            }}
            className="mt-3 min-h-11 rounded-lg border border-primary/30 bg-white px-4 font-semibold text-primary"
          >
            다시 불러오기
          </button>
        </div>
      )}
      {state?.status === "ready" && (
        <article className="mt-6">
          <header className="border-b border-[#e1e7ed] pb-5">
            <h1 className="text-2xl leading-snug font-bold break-keep text-navy">
              {state.notice.title}
            </h1>
            <time dateTime={state.notice.publishedAt} className="mt-2 block text-sm text-[#888]">
              {formatDateTime(state.notice.publishedAt)}
            </time>
          </header>
          <div className="py-6 text-base leading-8 break-words whitespace-pre-wrap text-[#333]">
            {state.notice.body}
          </div>
        </article>
      )}
    </div>
  );
}
