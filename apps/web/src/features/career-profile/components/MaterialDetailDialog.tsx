"use client";

import { useEffect, useRef, useState } from "react";
import { Download, History, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { materialApi, MaterialApiError } from "../api";
import {
  categoryLabel,
  fileSize,
  materialDateLabel,
  type CareerMaterial,
  type MaterialFile,
} from "../types";
import { safeMaterialLink } from "../validation";

const date = (value: string) => new Date(value).toLocaleDateString("ko-KR");

export function MaterialDetailDialog({
  item,
  signal,
  onClose,
  onUnauthorized,
}: {
  item: CareerMaterial;
  signal: AbortSignal;
  onClose: () => void;
  onUnauthorized: () => Promise<void>;
}) {
  const [versions, setVersions] = useState<MaterialFile[]>([item.currentFile]);
  const [selected, setSelected] = useState(item.currentFile);
  const [preview, setPreview] = useState<{ url: string; mime: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const scope = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    scope.current = controller;
    const combined = AbortSignal.any([signal, controller.signal]);
    materialApi.versions(item.id, combined).then(
      (data) => {
        if (!combined.aborted) setVersions(data);
      },
      (reason) => {
        if (!combined.aborted) {
          if (reason instanceof MaterialApiError && reason.status === 401) void onUnauthorized();
          else
            setError(reason instanceof Error ? reason.message : "버전 기록을 불러오지 못했습니다.");
        }
      },
    );
    return () => controller.abort();
  }, [item.id, signal, onUnauthorized, retry]);
  useEffect(() => {
    const controller = new AbortController();
    const combined = AbortSignal.any([signal, controller.signal]);
    let objectUrl: string | null = null;
    materialApi.file(item.id, selected.id, combined, true).then(
      (blob) => {
        if (combined.aborted) return;
        if (!["application/pdf", "image/jpeg", "image/png"].includes(blob.type)) {
          setError("미리보기할 수 없는 파일 형식입니다.");
          setLoading(false);
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setPreview({ url: objectUrl, mime: blob.type });
        setLoading(false);
      },
      (reason) => {
        if (!combined.aborted) {
          if (reason instanceof MaterialApiError && reason.status === 401) void onUnauthorized();
          else {
            setError(reason instanceof Error ? reason.message : "파일을 불러오지 못했습니다.");
            setLoading(false);
          }
        }
      },
    );
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [item.id, selected.id, signal, onUnauthorized, retry]);

  async function download() {
    const combined = AbortSignal.any([signal, scope.current!.signal]);
    setDownloading(true);
    setError("");
    try {
      const blob = await materialApi.file(item.id, selected.id, combined);
      if (combined.aborted) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = selected.name;
      link.click();
      // 브라우저가 다운로드를 시작한 다음 임시 URL을 해제한다.
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (reason) {
      if (!combined.aborted) {
        if (reason instanceof MaterialApiError && reason.status === 401) void onUnauthorized();
        else setError(reason instanceof Error ? reason.message : "다운로드하지 못했습니다.");
      }
    } finally {
      if (!combined.aborted) setDownloading(false);
    }
  }
  const link = safeMaterialLink(item.linkUrl);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-[800px]">
        <DialogHeader>
          <DialogTitle className="pr-5 leading-7 break-words">{item.title}</DialogTitle>
          <DialogDescription>
            {categoryLabel(item.category)}
            {item.issuer && ` · ${item.issuer}`} · {fileSize(selected.sizeBytes)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex min-w-0 items-center gap-2 text-[13px] text-[#5c5e68]">
            <History className="size-4 shrink-0 text-[#8a8c95]" aria-hidden />
            <span className="shrink-0">파일 버전</span>
            <select
              aria-label="파일 버전"
              value={selected.id}
              className="h-9 min-w-0 rounded-md border border-[#e2e2de] bg-white px-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
              onChange={(event) => {
                const version = versions.find((file) => file.id === event.target.value);
                if (version) {
                  setSelected(version);
                  setPreview(null);
                  setLoading(true);
                  setError("");
                }
              }}
            >
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  v{version.version} · {date(version.createdAt)}
                  {version.id === item.currentFile.id ? " · 현재" : ""}
                </option>
              ))}
            </select>
          </label>
          <Button onClick={download} disabled={downloading}>
            <Download className="size-4" aria-hidden />
            {downloading ? "다운로드 중…" : "파일 다운로드"}
          </Button>
        </div>
        <p className="text-xs break-all text-[#8a8c95]">{selected.name}</p>
        {error && (
          <div
            role="alert"
            className="rounded-md bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
          >
            {error}
            <button
              className="ml-2 font-semibold underline underline-offset-[3px]"
              disabled={downloading}
              onClick={() => {
                setError("");
                setLoading(true);
                setRetry((value) => value + 1);
              }}
            >
              다시 시도
            </button>
          </div>
        )}
        <div className="flex min-h-64 items-center justify-center overflow-hidden rounded-md border border-[#ececea] bg-[#f6f6f4]">
          {loading ? (
            <div className="py-12 text-center text-[13px] text-[#8a8c95]" role="status">
              <LoaderCircle className="mx-auto mb-3 size-5 animate-spin" aria-hidden />
              미리보기를 불러오고 있어요.
            </div>
          ) : preview?.mime.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview.url}
              alt={`${item.title} 첨부파일 미리보기`}
              className="max-h-[48dvh] max-w-full object-contain"
            />
          ) : preview?.mime === "application/pdf" ? (
            <iframe
              title={`${item.title} PDF 미리보기`}
              src={preview.url}
              sandbox=""
              referrerPolicy="no-referrer"
              className="h-[48dvh] w-full bg-white"
            />
          ) : (
            <p className="p-6 text-[13px] text-[#8a8c95]">파일 미리보기를 표시할 수 없습니다.</p>
          )}
        </div>
        {selected.mimeType === "application/pdf" && (
          <p className="text-xs text-[#8a8c95]">
            브라우저에서 PDF 미리보기가 지원되지 않으면 파일 다운로드를 이용해 주세요.
          </p>
        )}
        <dl className="grid gap-3 border-t border-[#f0f0ee] pt-4 text-[13px] sm:grid-cols-2">
          {item.occurredOn && (
            <div>
              <dt className="text-xs text-[#8a8c95]">{materialDateLabel(item.category)}</dt>
              <dd className="mt-0.5">{item.occurredOn}</dd>
            </div>
          )}
          {item.expiresOn && (
            <div>
              <dt className="text-xs text-[#8a8c95]">만료일</dt>
              <dd className="mt-0.5">{item.expiresOn}</dd>
            </div>
          )}
          {item.credentialNumber && (
            <div>
              <dt className="text-xs text-[#8a8c95]">자격번호</dt>
              <dd className="mt-0.5 break-all">{item.credentialNumber}</dd>
            </div>
          )}
          {item.description && (
            <div className="sm:col-span-2">
              <dt className="text-xs text-[#8a8c95]">설명·메모</dt>
              <dd className="mt-0.5 break-words whitespace-pre-wrap">{item.description}</dd>
            </div>
          )}
          {link && (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-xs text-[#8a8c95]">관련 링크</dt>
              <dd className="mt-0.5">
                <a
                  href={link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]"
                >
                  {link}
                </a>
              </dd>
            </div>
          )}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
