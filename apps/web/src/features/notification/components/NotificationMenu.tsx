"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import {
  notificationApi,
  type NotificationItem,
  type NotificationPage,
} from "@/features/notification/api";
import { personalErrorMessage } from "@/features/personal-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const mobileQuery = "(max-width: 767px)";

const NOTIFICATION_LABELS: Record<NotificationItem["type"], string> = {
  FAVORITE_DEADLINE: "관심 공고 마감 알림",
  INQUIRY_ANSWERED: "문의 답변 알림",
  COMMUNITY_COMMENT: "커뮤니티 댓글 알림",
};
const subscribeViewport = (listener: () => void) => {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

/** `sidebar`는 왼쪽 메뉴 틀(AppFrame)에 하나만 두는 경우다. 화면 폭과 무관하게 그리고 목록을 오른쪽으로 편다. */
export function NotificationMenu({
  mobile = false,
  sidebar = false,
}: {
  mobile?: boolean;
  sidebar?: boolean;
}) {
  const auth = useAuth();
  const isMobile = useSyncExternalStore(
    subscribeViewport,
    () => window.matchMedia(mobileQuery).matches,
    () => false,
  );
  // 두 헤더가 CSS로 숨겨져 함께 존재해도 알림 요청과 읽음 상태는 보이는 메뉴 한 곳에서 관리한다.
  return (sidebar || mobile === isMobile) && auth.status === "authenticated" && auth.user ? (
    <MemberNotifications key={auth.user.id} sidebar={sidebar} />
  ) : null;
}

function MemberNotifications({ sidebar = false }: { sidebar?: boolean }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<NotificationPage>({ items: [], total: 0, unreadCount: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; postingId?: string } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);
  const writeRef = useRef(0);
  const busyRef = useRef(false);
  const router = useRouter();

  const load = useCallback(async (offset = 0) => {
    const signal = controllerRef.current?.signal;
    if (!signal || signal.aborted || busyRef.current) return;
    const request = ++requestRef.current;
    const write = writeRef.current;
    setLoading(true);
    try {
      const next = await notificationApi.list(signal, offset);
      if (signal.aborted || request !== requestRef.current || write !== writeRef.current) return;
      setPage((previous) => ({
        ...next,
        items: offset
          ? [
              ...previous.items,
              ...next.items.filter((item) => !previous.items.some((saved) => saved.id === item.id)),
            ]
          : next.items,
      }));
      setError("");
    } catch (reason) {
      if (!signal.aborted && request === requestRef.current) {
        if ((reason as { status?: number })?.status === 401)
          setPage({ items: [], total: 0, unreadCount: 0 });
        setError(personalErrorMessage(reason));
      }
    } finally {
      if (!signal.aborted && request === requestRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    void load();
    // 미접속 중 저장된 알림을 다음 접속에 읽고, 접속 중에는 주기적으로 최신화한다.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);

  const select = async (item: NotificationItem) => {
    const signal = controllerRef.current?.signal;
    if (!signal || signal.aborted || busyRef.current) return;
    busyRef.current = true;
    writeRef.current++;
    requestRef.current++;
    setBusy(item.id);
    setLoading(false);
    setError("");
    setNotice(null);
    try {
      const updated = await notificationApi.read(item.id, signal);
      if (signal.aborted) return;
      setPage((previous) => ({
        ...previous,
        items: previous.items.map((saved) => (saved.id === updated.id ? updated : saved)),
        unreadCount: Math.max(0, previous.unreadCount - (item.readAt ? 0 : 1)),
      }));
      // 문의 답변 알림은 고객센터의 해당 문의로 간다. 공고 알림 처리는 아래 그대로다.
      if (updated.type === "INQUIRY_ANSWERED" && updated.inquiryId !== null) {
        setOpen(false);
        router.push(ROUTES.supportInquiry(updated.inquiryId));
      } else if (updated.type === "COMMUNITY_COMMENT" && updated.postId !== null) {
        // 내 글의 댓글 알림은 그 글로 간다. 숨김·삭제된 글은 이동하지 않고 안내만 한다 (S15P31B103-291).
        if (updated.targetStatus === "DELETED") {
          setNotice({ message: "삭제되었거나 숨겨진 글이에요." });
        } else {
          setOpen(false);
          router.push(ROUTES.communityView(updated.postId));
        }
      } else if (!updated.postingId) {
        setNotice({ message: "알림 대상을 확인할 수 없습니다." });
      } else if (updated.targetStatus === "DELETED")
        setNotice({ message: "삭제되었거나 더 이상 제공하지 않는 공고입니다." });
      else if (updated.targetStatus === "UNAVAILABLE")
        setNotice({ message: "현재 대상 공고를 확인할 수 없습니다. 잠시 후 다시 시도해 주세요." });
      else if (updated.targetStatus === "CLOSED")
        setNotice({
          message: "접수기간이 지난 공고입니다. 상세 내용은 확인할 수 있어요.",
          postingId: updated.postingId,
        });
      else {
        setOpen(false);
        router.push(ROUTES.jobView(updated.postingId));
      }
    } catch (reason) {
      if (!signal.aborted) {
        if ((reason as { status?: number })?.status === 401)
          setPage({ items: [], total: 0, unreadCount: 0 });
        setError(`${personalErrorMessage(reason)} 읽음 상태는 새로고침으로 확인해 주세요.`);
      }
    } finally {
      if (!signal.aborted) {
        busyRef.current = false;
        setBusy(null);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={page.unreadCount ? `알림 ${page.unreadCount}개 읽지 않음` : "알림"}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
        className="relative flex size-8 items-center justify-center"
      >
        <Bell aria-hidden className="size-5 text-[#5c5e68]" strokeWidth={1.75} />
        {page.unreadCount > 0 && (
          <span aria-hidden className="absolute top-0.5 right-1 size-2 rounded-full bg-primary" />
        )}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="알림 목록"
          className={cn(
            "fixed top-[60px] right-2 z-50 flex max-h-[min(560px,80dvh)] w-[min(360px,calc(100vw-16px))] flex-col overflow-hidden rounded-md border border-[#ececea] bg-white md:absolute md:top-full",
            sidebar ? "md:right-auto md:left-0 md:mt-2" : "md:right-0 md:mt-3",
          )}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-[#ececea] px-4 py-2.5">
            <h2 className="text-[13px] font-semibold text-[#5c5e68]">
              알림{" "}
              {page.unreadCount > 0 && <span className="text-[#0e7596]">{page.unreadCount}</span>}
            </h2>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={loading || Boolean(busy)}
                className="text-xs text-[#5c5e68] underline underline-offset-2 hover:text-[#1c1d22] disabled:opacity-50"
                onClick={() => void load()}
              >
                새로고침
              </button>
              <button aria-label="알림 닫기" onClick={() => setOpen(false)}>
                <X aria-hidden className="size-4" />
              </button>
            </div>
          </div>
          {error && (
            <p
              role="alert"
              className="border-b border-[#ececea] bg-[#fbeeea] px-4 py-2 text-[13px] text-[#b0452f]"
            >
              {error}
            </p>
          )}
          {notice && (
            <div
              role="status"
              className="border-b border-[#ececea] bg-[#f6f6f4] px-4 py-2 text-[13px] text-[#5c5e68]"
            >
              <p>{notice.message}</p>
              {notice.postingId && (
                <Link
                  href={ROUTES.jobView(notice.postingId)}
                  onClick={() => setOpen(false)}
                  className="mt-1 inline-block font-semibold text-[#1c1d22] underline"
                >
                  공고 상세 확인
                </Link>
              )}
            </div>
          )}
          <ul className="min-h-0 flex-1 overflow-y-auto bg-white">
            {page.items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void select(item)}
                  className={cn(
                    "flex w-full flex-col border-b border-[#f0f0ee] px-4 py-3 text-left hover:bg-[#f1f1ee] disabled:opacity-60",
                    item.readAt ? "bg-white" : "bg-[#f6f6f4]",
                  )}
                >
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#5c5e68]">
                      {NOTIFICATION_LABELS[item.type]}
                    </span>
                    <span className="text-xs text-[#8a8c95]">
                      {busy === item.id ? "처리 중…" : item.readAt ? "읽음" : "읽지 않음"}
                    </span>
                  </span>
                  {/* 제목이 위의 종류 이름과 같으면 같은 말이 두 줄로 겹치므로 한 번만 보인다. */}
                  {item.title !== NOTIFICATION_LABELS[item.type] && (
                    <span className="mt-1 text-sm font-semibold text-[#1c1d22]">{item.title}</span>
                  )}
                  <span className="mt-0.5 text-[13px] leading-5 text-[#5c5e68]">
                    {item.message}
                  </span>
                  <time dateTime={item.createdAt} className="mt-1.5 text-xs text-[#8a8c95]">
                    {formatDateTime(item.createdAt)}
                  </time>
                </button>
              </li>
            ))}
            {!loading && !error && !page.items.length && (
              <li className="px-4 py-16 text-center text-[13px] text-[#5c5e68]">
                아직 받은 알림이 없습니다.
                <span className="mt-2 block text-xs text-[#8a8c95]">
                  관심 공고는 마감 3일 전에 알려 드려요.
                  <br />
                  수시·마감 미정 공고는 알림이 없어요.
                </span>
              </li>
            )}
          </ul>
          {loading && (
            <p role="status" className="px-4 py-3 text-center text-[13px] text-[#8a8c95]">
              알림을 불러오는 중입니다…
            </p>
          )}
          {!loading && page.items.length < page.total && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => void load(page.items.length)}
              className="border-t border-[#ececea] px-4 py-2.5 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
            >
              이전 알림 더 보기
            </button>
          )}
        </div>
      )}
    </div>
  );
}
