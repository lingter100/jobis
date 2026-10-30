"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Pin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { noticeApi, type NoticePage, type NoticeSummary } from "@/features/notice/api";
import { formatDateTime } from "@/lib/date";

/** 사용자 공지 목록. 상단 고정 공지가 먼저 오고 그다음 최신순이다. */
export function NoticeList() {
  const [items, setItems] = useState<NoticeSummary[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const apply = useCallback((nextPage: number, result: NoticePage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setState("ready");
  }, []);

  useEffect(() => {
    let active = true;
    noticeApi.list(0).then(
      (result) => active && apply(0, result),
      () => active && setState("error"),
    );
    return () => {
      active = false;
    };
  }, [apply]);

  const load = async (nextPage: number) => {
    setState("loading");
    try {
      apply(nextPage, await noticeApi.list(nextPage));
    } catch {
      setState("error");
    }
  };

  return (
    <div>
      {items.length > 0 && (
        <ul className="border-t border-[#333]">
          {items.map((notice) => (
            <li key={notice.id} className="border-b border-[#e5e5e5]">
              <Link
                href={ROUTES.noticeView(notice.id)}
                className="flex items-center gap-3 px-2 py-4 hover:bg-ivory"
              >
                {notice.pinned && (
                  <span className="flex shrink-0 items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                    <Pin aria-hidden className="size-3" />
                    고정
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate text-base text-[#333]">
                  {notice.title}
                </span>
                <time dateTime={notice.publishedAt} className="shrink-0 text-sm text-[#888]">
                  {formatDateTime(notice.publishedAt).replace(/ \d{2}:\d{2}$/, "")}
                </time>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {state === "ready" && items.length === 0 && (
        <p className="border-t border-[#333] py-16 text-center text-sm text-[#777]">
          등록된 공지사항이 없어요.
        </p>
      )}
      {state === "loading" && (
        <p className="py-10 text-center text-sm text-[#777]">불러오는 중...</p>
      )}
      {state === "error" && (
        <div className="py-10 text-center text-sm text-red-700" role="alert">
          공지를 불러오지 못했어요.
          <Button variant="outline" className="ml-3" onClick={() => void load(page)}>
            다시 시도
          </Button>
        </div>
      )}
      {state === "ready" && hasNext && (
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={() => void load(page + 1)}>
            더 보기
          </Button>
        </div>
      )}
    </div>
  );
}
