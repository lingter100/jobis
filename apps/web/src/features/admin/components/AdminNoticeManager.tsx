"use client";

import { useCallback, useEffect, useState } from "react";
import { Pin, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { adminErrorMessage } from "@/features/admin/api";
import {
  NOTICE_PUBLISHED_LOCKED_MESSAGE,
  NOTICE_STATUS_LABEL,
  adminNoticeApi,
  type AdminNoticeDetail,
  type AdminNoticePage,
  type AdminNoticeStatus,
  type AdminNoticeSummary,
} from "@/features/admin/notice-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const EMPTY_FORM = { title: "", body: "", pinned: false };

const STATUS_STYLE: Record<AdminNoticeStatus, string> = {
  DRAFT: "bg-[#f1f1ee] text-[#5c5e68]",
  SCHEDULED: "bg-[#f6f6f4] text-[#5c5e68]",
  PUBLISHED: "bg-[#f1f1ee] text-primary",
};

function StatusBadge({ status }: { status: AdminNoticeStatus }) {
  return (
    <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", STATUS_STYLE[status])}>
      {NOTICE_STATUS_LABEL[status]}
    </span>
  );
}

/** SC-31 공지 관리. 작성(초안) → 저장 → 지금 게시 또는 예약 → 내리기 → 수정·삭제. */
export function AdminNoticeManager() {
  const [items, setItems] = useState<AdminNoticeSummary[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [listError, setListError] = useState("");

  /** null이면 아무것도 고르지 않은 상태, "new"면 새 공지 작성 중 */
  const [selected, setSelected] = useState<AdminNoticeDetail | "new" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [scheduleAt, setScheduleAt] = useState("");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const applyPage = useCallback((nextPage: number, result: AdminNoticePage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setListError("");
  }, []);

  useEffect(() => {
    let active = true;
    adminNoticeApi.list(0).then(
      (result) => active && applyPage(0, result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [applyPage]);

  const loadPage = async (nextPage: number) => {
    try {
      applyPage(nextPage, await adminNoticeApi.list(nextPage));
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  const showDetail = (detail: AdminNoticeDetail) => {
    setSelected(detail);
    setForm({ title: detail.title, body: detail.body, pinned: detail.pinned });
    setScheduleAt("");
  };

  /** 저장·게시 뒤 목록과 선택한 공지를 함께 최신으로 맞춘다. */
  const run = async (action: () => Promise<AdminNoticeDetail>, done: string) => {
    setPending(true);
    setMessage("");
    setError("");
    try {
      const detail = await action();
      showDetail(detail);
      setMessage(done);
      await loadPage(0);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  const open = async (id: number) => {
    setMessage("");
    setError("");
    try {
      showDetail(await adminNoticeApi.get(id));
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  };

  const startNew = () => {
    setSelected("new");
    setForm(EMPTY_FORM);
    setScheduleAt("");
    setMessage("");
    setError("");
  };

  const saved = selected !== null && selected !== "new" ? selected : null;
  const dirty =
    saved !== null &&
    (saved.title !== form.title || saved.body !== form.body || saved.pinned !== form.pinned);
  const published = saved?.status === "PUBLISHED";

  /** 게시 중인 공지의 저장·삭제는 서버에 보내지 않고 내리기를 안내한다. */
  const guidePublishedLocked = () => {
    setMessage("");
    setError(NOTICE_PUBLISHED_LOCKED_MESSAGE);
  };

  const requestDelete = () => {
    if (published) {
      guidePublishedLocked();
      return;
    }
    setDeleteError("");
    setConfirmDelete(true);
  };

  const deleteNotice = async () => {
    if (!saved) return;
    setPending(true);
    setDeleteError("");
    try {
      await adminNoticeApi.remove(saved.id);
      setConfirmDelete(false);
      setSelected(null);
      setError("");
      setMessage("삭제했어요.");
      await loadPage(0);
    } catch (caught) {
      setDeleteError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">공지사항 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        새 공지는 작성 중으로 저장돼요. 게시하거나 예약해야 사용자에게 보여요.
      </p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[340px_1fr]">
        <div className="rounded border border-[#ececea] bg-white">
          <div className="flex items-center justify-between border-b border-[#ececea] px-4 py-3">
            <span className="text-sm font-semibold text-[#1c1d22]">전체 공지</span>
            <Button size="sm" onClick={startNew}>
              <Plus aria-hidden />새 공지
            </Button>
          </div>
          {listError && (
            <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
              {listError}
            </p>
          )}
          {!listError && items.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">아직 공지가 없어요.</p>
          )}
          <ul>
            {items.map((item) => (
              <li key={item.id} className="border-b border-[#f0f0ee] last:border-b-0">
                <button
                  type="button"
                  onClick={() => void open(item.id)}
                  className={cn(
                    "block w-full px-4 py-3 text-left hover:bg-[#f6f6f4]",
                    saved?.id === item.id && "bg-[#f6f6f4]",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <StatusBadge status={item.status} />
                    {item.pinned && (
                      <Pin aria-label="상단 고정" className="size-3.5 text-primary" />
                    )}
                  </span>
                  <span className="mt-1 block truncate text-sm text-[#1c1d22]">{item.title}</span>
                  <span className="mt-0.5 block text-xs text-[#8a8c95]">
                    {item.publishedAt
                      ? `게시 ${formatDateTime(item.publishedAt)}`
                      : `수정 ${formatDateTime(item.updatedAt)}`}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasNext && (
            <div className="border-t border-[#ececea] p-3 text-center">
              <Button variant="outline" size="sm" onClick={() => void loadPage(page + 1)}>
                더 보기
              </Button>
            </div>
          )}
        </div>

        <div className="rounded border border-[#ececea] bg-white p-5">
          {selected === null ? (
            <div className="py-16 text-center">
              {message && (
                <p role="status" className="mb-3 text-sm font-semibold text-navy">
                  {message}
                </p>
              )}
              <p className="text-sm text-[#5c5e68]">
                왼쪽에서 공지를 고르거나 새 공지를 작성해 주세요.
              </p>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (published) {
                  guidePublishedLocked();
                  return;
                }
                void run(
                  () =>
                    saved ? adminNoticeApi.update(saved.id, form) : adminNoticeApi.create(form),
                  "저장했어요.",
                );
              }}
            >
              <div className="flex items-center gap-2">
                {saved ? <StatusBadge status={saved.status} /> : <StatusBadge status="DRAFT" />}
                {saved?.publishedAt && (
                  <span className="text-xs text-[#5c5e68]">
                    게시 시각 {formatDateTime(saved.publishedAt)}
                  </span>
                )}
              </div>
              <label className="block text-sm font-medium text-[#1c1d22]">
                제목
                <Input
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  maxLength={200}
                  required
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium text-[#1c1d22]">
                본문 <span className="font-normal text-[#8a8c95]">(일반 텍스트, 줄바꿈 유지)</span>
                <Textarea
                  value={form.body}
                  onChange={(event) => setForm({ ...form, body: event.target.value })}
                  maxLength={20000}
                  required
                  rows={12}
                  className="mt-2 min-h-60"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-[#1c1d22]">
                <input
                  type="checkbox"
                  checked={form.pinned}
                  onChange={(event) => setForm({ ...form, pinned: event.target.checked })}
                />
                목록 상단에 고정
              </label>

              {error && (
                <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
                  {error}
                </p>
              )}
              {message && (
                <p role="status" className="rounded bg-[#eaf5f1] px-3 py-2 text-sm text-navy">
                  {message}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-[#f0f0ee] pt-4">
                <Button
                  type="submit"
                  disabled={pending || (saved !== null && !published && !dirty)}
                >
                  저장
                </Button>
                {saved && saved.status !== "PUBLISHED" && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending || dirty}
                      onClick={() =>
                        void run(() => adminNoticeApi.publish(saved.id), "게시했어요.")
                      }
                    >
                      지금 게시
                    </Button>
                    <Input
                      type="datetime-local"
                      aria-label="예약 게시 시각"
                      value={scheduleAt}
                      onChange={(event) => setScheduleAt(event.target.value)}
                      className="w-auto"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending || dirty || !scheduleAt}
                      onClick={() =>
                        void run(
                          () =>
                            adminNoticeApi.publish(saved.id, new Date(scheduleAt).toISOString()),
                          "게시를 예약했어요.",
                        )
                      }
                    >
                      예약 게시
                    </Button>
                  </>
                )}
                {saved && saved.status !== "DRAFT" && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={pending}
                    onClick={() => void run(() => adminNoticeApi.unpublish(saved.id), "내렸어요.")}
                  >
                    내리기
                  </Button>
                )}
                {saved && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    onClick={requestDelete}
                    className="ml-auto text-[#b0452f]"
                  >
                    삭제
                  </Button>
                )}
              </div>
              {published ? (
                <p className="text-xs text-[#8a8c95]">
                  게시 중인 공지는 내린 뒤 수정·삭제할 수 있어요.
                </p>
              ) : (
                dirty && (
                  <p className="text-xs text-[#8a8c95]">바꾼 내용을 저장해야 게시할 수 있어요.</p>
                )
              )}
            </form>
          )}
        </div>
      </div>

      <Dialog
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirmDelete(false);
        }}
      >
        <DialogContent
          showCloseButton={!pending}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>공지를 삭제할까요?</DialogTitle>
            <DialogDescription>
              {`‘${saved?.title ?? ""}’은(는) 목록에서 사라지고 10일 뒤 완전히 지워져요.`}
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
              {deleteError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={pending} onClick={() => setConfirmDelete(false)}>
              취소
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => void deleteNotice()}>
              {pending ? "삭제 중…" : "삭제"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
