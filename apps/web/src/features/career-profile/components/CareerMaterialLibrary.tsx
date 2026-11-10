"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Award,
  BookOpen,
  Check,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  ImageIcon,
  LoaderCircle,
  LockKeyhole,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SquarePen,
  Trash2,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { ApplicationProfileEditor } from "@/features/application-profile/ApplicationProfileEditor";
import { materialApi, MaterialApiError } from "../api";
import {
  MATERIAL_CATEGORIES,
  categoryLabel,
  fileSize,
  type CareerMaterial,
  type MaterialCategory,
} from "../types";
import { MaterialFormDialog } from "./MaterialFormDialog";
import { MaterialDetailDialog } from "./MaterialDetailDialog";
import { createThumbnailQueue, waitForThumbnailRetry } from "../thumbnail-queue";

const queueThumbnail = createThumbnailQueue();

const icons = {
  CERTIFICATE: ShieldCheck,
  PHOTO: ImageIcon,
  AWARD: Award,
  PORTFOLIO: FolderOpen,
  RESUME: FileText,
  CAREER_STATEMENT: FileText,
  EMPLOYMENT_PROOF: FileText,
  LANGUAGE_TEST: FileText,
  COVER_LETTER: FileText,
  TRANSCRIPT: FileText,
  GRADUATION: BookOpen,
  MILITARY: ShieldCheck,
  EDUCATION: BookOpen,
  OTHER: FileText,
};
const date = (value: string) => new Date(value).toLocaleDateString("ko-KR");
type FormState = {
  mode: "create" | "edit" | "replace";
  item?: CareerMaterial;
  category?: MaterialCategory;
};

export function CareerMaterialLibrary() {
  const { user, status, refresh } = useAuth();
  const title = (
    <div>
      <p className="mb-2 text-sm font-semibold tracking-wide text-primary">MY CAREER</p>
      <h1 className="text-2xl font-bold tracking-tight text-[#263746] sm:text-3xl">
        내 이력·첨부자료
      </h1>
      <p className="mt-3 text-sm leading-6 text-[#647587] sm:text-base">
        자격증부터 포트폴리오까지, 지원에 필요한 자료를 한곳에 보관하세요.
      </p>
      <ApplicationProfileEditor />
    </div>
  );
  return (
    <div className="min-w-0 flex-1 bg-[#f7f9fb]">
      <div className="mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-8 sm:py-8">
        {status === "authenticated" && user ? (
          <MaterialWorkspace key={user.id} title={title} onUnauthorized={refresh} />
        ) : (
          <>
            {title}
            <div className="mt-8 rounded-2xl border border-[#e2e8ee] bg-white px-6 py-14 text-center">
              {status === "loading" ? (
                <>
                  <LoaderCircle
                    className="mx-auto mb-4 size-8 animate-spin text-primary"
                    aria-hidden
                  />
                  <p role="status">계정을 확인하고 있어요.</p>
                </>
              ) : status === "unavailable" ? (
                <>
                  <p className="font-semibold">계정 정보를 불러오지 못했어요.</p>
                  <p className="mt-2 text-sm text-[#667788]">연결을 확인하고 다시 시도해 주세요.</p>
                  <Button className="mt-5" onClick={refresh}>
                    다시 확인
                  </Button>
                </>
              ) : (
                <>
                  <LockKeyhole className="mx-auto mb-4 size-10 text-primary" aria-hidden />
                  <h2 className="text-lg font-bold">나만의 이력 자료를 안전하게 보관하세요</h2>
                  <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-[#667788]">
                    로그인하면 자격증, 증명사진, 상장, 포트폴리오를 저장하고 다른 기기에서도 다시 열
                    수 있어요.
                  </p>
                  <Button asChild className="mt-6">
                    <Link href={ROUTES.auth}>로그인하고 시작하기</Link>
                  </Button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function MaterialWorkspace({
  title,
  onUnauthorized,
}: {
  title: React.ReactNode;
  onUnauthorized: () => Promise<void>;
}) {
  const [items, setItems] = useState<CareerMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [deleted, setDeleted] = useState(false);
  const [filter, setFilter] = useState<MaterialCategory | "ALL">("ALL");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<FormState | null>(null);
  const [detail, setDetail] = useState<CareerMaterial | null>(null);
  const [remove, setRemove] = useState<{ item: CareerMaterial; permanent: boolean } | null>(null);
  const [removeError, setRemoveError] = useState("");
  const [busy, setBusy] = useState(false);
  const scope = useRef<AbortController | null>(null);
  const [signal, setSignal] = useState<AbortSignal | null>(null);

  const failed = useCallback(
    (reason: unknown, signal: AbortSignal) => {
      if (signal.aborted) return;
      if (reason instanceof MaterialApiError && reason.status === 401) {
        setItems([]);
        setForm(null);
        setDetail(null);
        setRemove(null);
        scope.current?.abort();
        void onUnauthorized();
      } else setError(reason instanceof Error ? reason.message : "자료를 불러오지 못했습니다.");
    },
    [onUnauthorized],
  );

  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    materialApi.list(controller.signal, deleted).then(
      (data) => {
        if (!controller.signal.aborted) {
          setSignal(controller.signal);
          setItems(data);
          setLoading(false);
        }
      },
      (reason) => {
        if (!controller.signal.aborted) {
          setSignal(controller.signal);
          failed(reason, controller.signal);
          setLoading(false);
        }
      },
    );
    return () => controller.abort();
  }, [deleted, failed, reload]);

  function refreshList(message = "") {
    setError("");
    setNotice(message);
    setLoading(true);
    setReload((value) => value + 1);
  }
  function switchTrash(value: boolean) {
    if (!busy) {
      setItems([]);
      setDeleted(value);
      setFilter("ALL");
      setError("");
      setNotice("");
      setLoading(true);
    }
  }
  function openCreate() {
    setForm({ mode: "create", category: filter === "ALL" ? "CERTIFICATE" : filter });
  }
  function confirmRemove(item: CareerMaterial, permanent = false) {
    setRemoveError("");
    setRemove({ item, permanent });
  }
  async function deleteOrRestore(item: CareerMaterial, restore: boolean, permanent = false) {
    const signal = scope.current?.signal;
    if (!signal || signal.aborted || busy) return;
    setBusy(true);
    setError("");
    setRemoveError("");
    try {
      if (restore) await materialApi.restore(item.id, item.revision, signal);
      else if (permanent) await materialApi.purge(item.id, item.revision, signal);
      else await materialApi.remove(item.id, item.revision, signal);
      if (!signal.aborted) {
        setRemove(null);
        refreshList(
          restore
            ? "자료를 복원했어요."
            : permanent
              ? "자료와 첨부파일을 영구 삭제했어요."
              : "자료를 휴지통으로 이동했어요. 7일 이내 복원할 수 있습니다.",
        );
      }
    } catch (reason) {
      if (!signal.aborted)
        setRemoveError(
          reason instanceof Error ? reason.message : "삭제하지 못했습니다. 다시 시도해 주세요.",
        );
      failed(reason, signal);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const filtered = items.filter(
    (item) =>
      (filter === "ALL" || item.category === filter) &&
      `${item.title} ${item.issuer ?? ""} ${item.currentFile.name}`
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  return (
    <>
      <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-start">
        {title}
        <Button
          className="h-11 shrink-0 rounded-xl px-5 shadow-sm"
          disabled={loading || busy || !signal || signal.aborted}
          onClick={openCreate}
        >
          <Plus className="size-4" aria-hidden />
          자료 추가
        </Button>
      </div>
      <div className="mt-4 flex flex-col justify-between gap-3 rounded-xl border border-[#dce9ed] bg-[#eef6f8] px-4 py-3 sm:flex-row sm:items-center">
        <p className="flex items-center gap-2 text-sm text-[#43697a]">
          <LockKeyhole className="size-4 shrink-0" aria-hidden />
          첨부자료는 본인만 확인할 수 있어요.
        </p>
        <Link
          href={ROUTES.experiences}
          className="flex items-center gap-1.5 text-sm font-semibold text-[#43697a] hover:underline"
        >
          <BookOpen className="size-4" aria-hidden />
          프로젝트·활동 경험 기록하기
          <ExternalLink className="size-3.5" aria-hidden />
        </Link>
      </div>
      <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-lg bg-[#eaf0f4] p-1">
          <button
            type="button"
            aria-pressed={!deleted}
            onClick={() => deleted && switchTrash(false)}
            disabled={busy}
            className={`rounded-md px-4 py-2 text-sm font-semibold ${!deleted ? "bg-white text-[#263746] shadow-sm" : "text-[#687b8a]"}`}
          >
            내 자료
          </button>
          <button
            type="button"
            aria-pressed={deleted}
            onClick={() => !deleted && switchTrash(true)}
            disabled={busy}
            className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold ${deleted ? "bg-white text-[#263746] shadow-sm" : "text-[#687b8a]"}`}
          >
            <Trash2 className="size-3.5" aria-hidden />
            휴지통
          </button>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-[#dbe3e9] bg-white px-3 py-2 focus-within:border-primary">
            <Search className="size-4 shrink-0 text-[#93a1ad]" aria-hidden />
            <span className="sr-only">자료 검색</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="자료 제목, 기관, 파일명 검색"
              className="w-full min-w-0 bg-transparent text-sm outline-none sm:w-56"
            />
          </label>
          <Button
            variant="outline"
            size="icon"
            aria-label="자료 새로고침"
            disabled={loading || busy}
            onClick={() => refreshList()}
          >
            <RefreshCw className="size-4" aria-hidden />
          </Button>
        </div>
      </div>
      {deleted && (
        <p className="mt-4 text-sm text-[#667788]">
          삭제 후 7일 이내 복원할 수 있습니다. 영구 삭제한 자료는 복원할 수 없습니다.
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2 border-b border-[#e1e7ed] pb-4" aria-label="자료 종류 필터">
        {[{ value: "ALL", label: "전체" }, ...MATERIAL_CATEGORIES].map((category) => (
          <button
            key={category.value}
            type="button"
            aria-pressed={filter === category.value}
            onClick={() => setFilter(category.value as MaterialCategory | "ALL")}
            className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${filter === category.value ? "border-primary bg-primary text-white" : "border-[#dce3e9] bg-white text-[#657789] hover:border-primary"}`}
          >
            {category.label}
            <span className="ml-2 inline-flex min-w-5 justify-center rounded-full bg-current/10 px-1 text-xs tabular-nums">
              {category.value === "ALL"
                ? items.length
                : items.filter((item) => item.category === category.value).length}
            </span>
          </button>
        ))}
      </div>
      {notice && (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-lg bg-[#eaf7f0] px-4 py-3 text-sm text-[#27724b]"
        >
          <Check className="size-4 shrink-0" aria-hidden />
          {notice}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-[#f0cec5] bg-[#fff5f2] p-4 text-sm text-[#9b3c26]"
        >
          {error}
          <button
            type="button"
            className="ml-3 underline"
            disabled={busy}
            onClick={() => refreshList()}
          >
            다시 불러오기
          </button>
        </div>
      )}
      {loading ? (
        <div
          className="mt-6 rounded-2xl border border-[#e1e7ed] bg-white py-12 text-center text-sm text-[#667788]"
          role="status"
        >
          <LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-primary" aria-hidden />
          자료를 불러오고 있어요.
        </div>
      ) : !error && filtered.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[#e1e7ed] bg-white px-5 py-10 text-center">
          <FolderOpen className="mx-auto mb-4 size-12 text-[#a6bdcb]" aria-hidden />
          <h2 className="text-lg font-semibold text-[#354b5a]">
            {query
              ? "검색 결과가 없어요"
              : deleted
                ? "휴지통이 비어 있어요"
                : filter === "ALL"
                  ? "첫 이력 자료를 등록해 보세요"
                  : `${categoryLabel(filter)} 자료를 등록해 보세요`}
          </h2>
          <p className="mt-2 text-sm leading-6 text-[#7a8c99]">
            {query
              ? "다른 제목이나 기관명으로 검색해 주세요."
              : deleted
                ? "삭제한 자료는 이곳에서 확인할 수 있어요."
                : "자격증, 증명사진, 상장과 각종 증명서를 PDF·이미지로 저장할 수 있어요."}
          </p>
          {!deleted && !query && (
            <Button variant="outline" className="mt-5" onClick={openCreate}>
              <Plus className="size-4" aria-hidden />
              자료 추가
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <MaterialCard
              key={`${item.id}:${item.revision}`}
              item={item}
              signal={signal!}
              busy={busy}
              onOpen={() => setDetail(item)}
              onEdit={() => setForm({ mode: "edit", item })}
              onReplace={() => setForm({ mode: "replace", item })}
              onRemove={() => confirmRemove(item)}
              onPurge={() => confirmRemove(item, true)}
              onRestore={() => deleteOrRestore(item, true)}
              onUnauthorized={onUnauthorized}
            />
          ))}
        </div>
      )}
      <p className="mt-6 text-xs leading-5 text-[#8696a3]">
        PDF·JPG·PNG, 파일당 최대 10 MB · 증명사진은 JPG·PNG로 등록해 주세요.
      </p>
      {form && signal && (
        <MaterialFormDialog
          key={`${form.mode}:${form.item?.id ?? "new"}`}
          item={form.item}
          initialCategory={form.category}
          mode={form.mode}
          signal={signal}
          onClose={() => setForm(null)}
          onSaved={(category) => {
            setForm(null);
            if (deleted) switchTrash(false);
            if (filter !== "ALL") setFilter(category);
            refreshList(
              form.mode === "replace" ? "새 파일 버전을 저장했어요." : "자료를 저장했어요.",
            );
          }}
          onExisting={(existing) => {
            setForm(null);
            if (Boolean(existing.deletedAt) !== deleted) switchTrash(Boolean(existing.deletedAt));
            setQuery("");
            setFilter("ALL");
            refreshList(
              "이미 저장된 자료를 불러왔어요. 자료 카드에서 정보를 수정하거나 파일을 교체할 수 있습니다.",
            );
          }}
          onUnauthorized={() => {
            setForm(null);
            void onUnauthorized();
          }}
        />
      )}
      {detail && signal && (
        <MaterialDetailDialog
          key={`${detail.id}:${detail.revision}`}
          item={detail}
          signal={signal}
          onClose={() => setDetail(null)}
          onUnauthorized={onUnauthorized}
        />
      )}
      <Dialog
        open={Boolean(remove)}
        onOpenChange={(open) => {
          if (!open && !busy) setRemove(null);
        }}
      >
        <DialogContent
          showCloseButton={!busy}
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle>
              {remove?.permanent ? "자료를 영구 삭제할까요?" : "자료를 휴지통으로 이동할까요?"}
            </DialogTitle>
            <DialogDescription>
              {remove?.permanent
                ? `‘${remove.item.title}’의 정보와 모든 첨부파일 버전을 영구 삭제합니다. 삭제 후에는 복원할 수 없습니다.`
                : `‘${remove?.item.title}’의 파일과 이전 버전은 휴지통에서 열 수 없습니다. 삭제 후 7일 이내 복원할 수 있어요.`}
            </DialogDescription>
          </DialogHeader>
          {removeError && (
            <p role="alert" className="rounded-lg bg-[#fff4f0] p-3 text-sm text-[#9b3c26]">
              {removeError}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setRemove(null)}>
              취소
            </Button>
            <Button
              variant={remove?.permanent ? "destructive" : "default"}
              disabled={busy}
              onClick={() => remove && deleteOrRestore(remove.item, false, remove.permanent)}
            >
              {busy ? "처리 중…" : remove?.permanent ? "영구 삭제" : "휴지통으로 이동"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MaterialCard({
  item,
  signal,
  busy,
  onOpen,
  onEdit,
  onReplace,
  onRemove,
  onPurge,
  onRestore,
  onUnauthorized,
}: {
  item: CareerMaterial;
  signal: AbortSignal;
  busy: boolean;
  onOpen: () => void;
  onEdit: () => void;
  onReplace: () => void;
  onRemove: () => void;
  onPurge: () => void;
  onRestore: () => void;
  onUnauthorized: () => Promise<void>;
}) {
  const Icon = icons[item.category];
  const [now] = useState(() => Date.now());
  const expired = Boolean(item.purgeAfter && new Date(item.purgeAfter).getTime() <= now);
  return (
    <article className="min-w-0 overflow-hidden rounded-2xl border border-[#e0e7ed] bg-white shadow-[0_2px_6px_#24415c03]">
      <button
        type="button"
        onClick={onOpen}
        disabled={Boolean(item.deletedAt)}
        aria-label={`${item.title} 자료 열기`}
        className="relative flex h-36 w-full items-center justify-center overflow-hidden bg-[#edf3f7] disabled:cursor-default"
      >
        {!item.deletedAt && item.currentFile.mimeType.startsWith("image/") ? (
          <MaterialThumbnail item={item} signal={signal} onUnauthorized={onUnauthorized} />
        ) : (
          <Icon className="size-12 text-[#8daebf]" strokeWidth={1.3} aria-hidden />
        )}
        <span className="absolute top-3 left-3 rounded-md bg-white/95 px-2 py-1 text-xs font-semibold text-[#597588]">
          {categoryLabel(item.category)}
        </span>
        {item.isPrimary && !item.deletedAt && (
          <span className="absolute top-3 right-3 rounded-md bg-[#4e8fae] px-2 py-1 text-xs text-white">
            대표 사진
          </span>
        )}
      </button>
      <div className="p-4">
        <h2 className="truncate text-base font-bold text-[#2e4352]" title={item.title}>
          {item.title}
        </h2>
        <p className="mt-1 truncate text-sm text-[#758997]">
          {item.issuer || item.description || "등록한 첨부자료"}
        </p>
        <div className="mt-4 flex min-w-0 items-center gap-2 text-xs text-[#8a9aa6]">
          <FileText className="size-3.5 shrink-0" aria-hidden />
          <span className="truncate" title={item.currentFile.name}>
            {item.currentFile.name}
          </span>
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-1 text-xs text-[#8a9aa6]">
          <span>{fileSize(item.currentFile.sizeBytes)}</span>
          <span>v{item.currentFile.version}</span>
          <span>{date(item.updatedAt)} 수정</span>
        </div>
        {item.deletedAt ? (
          <div className="mt-4 border-t border-[#eef2f5] pt-3">
            <p className="mb-3 text-xs text-[#8a7a6c]">
              {expired
                ? "복원 가능 기간이 지났습니다."
                : item.purgeAfter
                  ? `${date(item.purgeAfter)}까지 복원 가능`
                  : "삭제 후 7일 이내 복원 가능"}
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="flex-1"
                disabled={busy || expired}
                onClick={onRestore}
              >
                <RotateCcw className="size-3.5" aria-hidden />
                복원
              </Button>
              <Button
                variant="destructive"
                size="sm"
                className="flex-1"
                disabled={busy}
                onClick={onPurge}
                aria-label={`${item.title} 영구 삭제`}
              >
                <Trash2 className="size-3.5" aria-hidden />
                영구 삭제
              </Button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[#eef2f5] pt-3">
            <Button size="sm" variant="outline" onClick={onOpen} className="mr-auto">
              <Download className="size-3.5" aria-hidden />
              열기·다운로드
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={`${item.title} 정보 수정`}
              title="정보 수정"
              onClick={onEdit}
            >
              <SquarePen className="size-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={`${item.title} 파일 교체`}
              title="파일 교체"
              onClick={onReplace}
            >
              <Upload className="size-4" aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-8"
              aria-label={`${item.title} 삭제`}
              title="휴지통으로 이동"
              onClick={onRemove}
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function MaterialThumbnail({
  item,
  signal,
  onUnauthorized,
}: {
  item: CareerMaterial;
  signal: AbortSignal;
  onUnauthorized: () => Promise<void>;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let objectUrl: string | null = null;
    const controller = new AbortController();
    const combined = AbortSignal.any([signal, controller.signal]);
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        queueThumbnail(combined, async () => {
          for (let attempt = 0; ; attempt++) {
            try {
              return await materialApi.file(item.id, item.currentFile.id, combined, true);
            } catch (reason) {
              if (
                combined.aborted ||
                !(reason instanceof MaterialApiError) ||
                reason.status !== 429 ||
                attempt >= 2
              )
                throw reason;
              await waitForThumbnailRetry(combined, attempt === 0 ? 300 : 900);
            }
          }
        }).then(
          (blob) => {
            if (combined.aborted || !["image/jpeg", "image/png"].includes(blob.type)) return;
            objectUrl = URL.createObjectURL(blob);
            setUrl(objectUrl);
          },
          (reason) => {
            if (!combined.aborted && reason instanceof MaterialApiError && reason.status === 401)
              void onUnauthorized();
          },
        );
      },
      { rootMargin: "100px" },
    );
    if (element.current) observer.observe(element.current);
    return () => {
      observer.disconnect();
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, item.currentFile.id, onUnauthorized, signal]);
  return (
    <span ref={element} className="flex size-full items-center justify-center">
      {url /* 인증된 Blob은 Next 이미지 최적화 서버로 보내지 않는다. */ ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="size-full object-contain p-3" />
      ) : (
        <ImageIcon className="size-10 text-[#8daebf]" strokeWidth={1.3} aria-hidden />
      )}
    </span>
  );
}
