"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";

import { AI_API_URL } from "@/features/job-posting/api";
import { PostingHtml } from "@/features/job-posting/components/PostingHtml";
import type { JobPosition, JobPosting } from "@/features/job-posting/types";

const CONTENT_MESSAGE = {
  pending: "아직 공고 원문이 준비되지 않았습니다.",
  empty: "공고 원문을 찾지 못했습니다.",
  blocked: "이 사이트는 원문 수집을 허용하지 않습니다.",
  error: "공고 원문을 불러오지 못했습니다.",
} as const;

/**
 * 공고 원문. 여러 직무가 묶인 공고는 직무를 골라 그 직무의 원문을 본다. (공고 상세 화면용)
 */
export function PostingContent({ posting, loading }: { posting: JobPosting; loading?: boolean }) {
  const withContent = posting.positions.filter((position) => position.content || position.imageUrl);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    withContent.find((position) => position.id === selectedId) ??
    withContent[0] ??
    posting.positions[0];

  return (
    <div className="mt-6">
      {withContent.length > 1 && (
        <label className="mb-3 flex items-center gap-2 text-sm text-[#555]">
          <span className="shrink-0">직무별 원문</span>
          <select
            value={selected?.id ?? ""}
            onChange={(event) => setSelectedId(event.target.value)}
            className="h-9 min-w-0 flex-1 rounded-md border border-[#ddd] bg-white px-2 text-[#333]"
          >
            {withContent.map((position) => (
              <option key={position.id} value={position.id}>
                {position.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <PositionContent
        position={selected}
        applyUrl={posting.applyUrl}
        loading={loading}
        className="rounded-md border border-[#eee] bg-white p-5"
      />
    </div>
  );
}

/**
 * 직무 하나의 원문.
 * 원래 채용 사이트의 공고 HTML을 그대로 보여 준다. 회사가 올린 공고 이미지는 원본 파일 주소 그대로라
 * 잘리지 않고 원래 해상도로 보인다. 원문 HTML이 없을 때만 원문 화면 캡처(있으면)를 보여 준다.
 */
export function PositionContent(props: {
  position: JobPosition | undefined;
  applyUrl: string;
  loading?: boolean;
  className?: string;
}) {
  const { position, applyUrl } = props;
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const link = position?.applyUrl || applyUrl;
  const source = (
    <p className="mt-2 flex items-center justify-end gap-1 text-xs text-[#999]">
      채용 사이트의 공고 원문을 그대로 가져왔습니다.
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-primary underline underline-offset-2"
        >
          원문 사이트
          <ExternalLink aria-hidden className="size-3" />
        </a>
      )}
    </p>
  );
  if (position?.content) {
    return (
      <div>
        {position.contentDelivery?.state === "stale" && (
          <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
            이전에 수집한 원문입니다. 변경된 내용은 원문 사이트에서 확인해 주세요.
          </p>
        )}
        <PostingHtml html={position.content} className={props.className} />
        {source}
      </div>
    );
  }
  const imageUrl = position?.imageUrl;
  if (imageUrl && failedImage !== imageUrl) {
    return (
      <figure>
        {/* 원문 캡처는 AI 서버가 주는 정적 이미지라 next/image 최적화를 쓰지 않는다 (정적 export) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`${AI_API_URL}${imageUrl}`}
          alt={`${position?.name ?? "공고"} 원문`}
          loading="lazy"
          onError={() => setFailedImage(imageUrl)}
          className="mx-auto block h-auto max-w-full rounded-md border border-[#eee]"
        />
        <figcaption className="mt-2 flex items-center justify-end gap-1 text-xs text-[#999]">
          채용 사이트의 공고 원문 화면입니다.
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-primary underline underline-offset-2"
            >
              원문 사이트
              <ExternalLink aria-hidden className="size-3" />
            </a>
          )}
        </figcaption>
      </figure>
    );
  }
  return <PositionText {...props} />;
}

function PositionText({
  position,
  applyUrl,
  loading,
  className,
}: {
  position: JobPosition | undefined;
  applyUrl: string;
  loading?: boolean;
  className?: string;
}) {
  if (position?.content) return <PostingHtml html={position.content} className={className} />;
  // 상태가 없으면 원문이 담긴 공고를 받지 못한 것이다 (목록 데이터만 있음)
  const status = loading ? "pending" : (position?.contentStatus ?? "error");
  const refreshState = position?.contentDelivery?.refreshState;
  const preparing = ["queued", "running", "deferred"].includes(refreshState ?? "");
  const link = position?.applyUrl || applyUrl;
  return (
    <div className="flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-md bg-ivory px-4 py-6 text-center text-sm text-[#777]">
      <p role="status" aria-live="polite">
        {loading
          ? "공고 원문을 불러오는 중입니다…"
          : preparing
            ? "상세 요강 원문을 준비하고 있습니다."
            : CONTENT_MESSAGE[status === "ok" ? "pending" : status]}
      </p>
      {!loading && preparing && (
        <p className="max-w-md text-xs leading-5">
          잠시 동안 자동으로 다시 확인합니다. 시간이 오래 걸리면 다시 확인하거나 채용 사이트에서
          확인해 주세요.
        </p>
      )}
      {!loading && (preparing || status === "pending" || status === "error") && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="text-xs font-medium text-primary underline underline-offset-4"
        >
          원문 다시 확인
        </button>
      )}
      {link && !loading && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="rounded-md border border-primary/30 bg-white px-4 py-2 text-primary"
        >
          채용 사이트에서 보기
        </a>
      )}
    </div>
  );
}
