"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";

import { AI_API_URL } from "@/features/job-posting/api";
import { FormattedPosting } from "@/features/job-posting/components/FormattedPosting";
import { PostingHtml } from "@/features/job-posting/components/PostingHtml";
import type { JobPosition, JobPosting } from "@/features/job-posting/types";

const CONTENT_MESSAGE = {
  pending: "아직 공고 원문이 준비되지 않았습니다.",
  empty: "공고 원문을 찾지 못했습니다.",
  blocked: "이 사이트는 원문 수집을 허용하지 않습니다.",
  error: "공고 원문을 불러오지 못했습니다.",
} as const;

/**
 * 공고 상세. 여러 직무가 묶인 공고는 직무별 저장 결과 또는 원문을 선택한다.
 */
export function PostingContent({ posting, loading }: { posting: JobPosting; loading?: boolean }) {
  const withContent = posting.positions.filter(
    (position) => position.formatUrl || position.content || position.imageUrl,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected =
    withContent.find((position) => position.id === selectedId) ??
    withContent[0] ??
    posting.positions[0];

  return (
    <div className="mt-6">
      {withContent.length > 1 && (
        <label className="mb-3 flex items-center gap-2 text-[13px] text-[#5c5e68]">
          <span className="shrink-0">모집 직무</span>
          <select
            value={selected?.id ?? ""}
            onChange={(event) => setSelectedId(event.target.value)}
            className="h-9 min-w-0 flex-1 rounded-md border border-[#e2e2de] bg-white px-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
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
        className="border-t border-[#f0f0ee] pt-4"
      />
    </div>
  );
}

/**
 * 표 API가 활성화된 직무는 저장된 분석 결과를 표시한다.
 * 표 API가 없는 환경은 기존 원문 HTML·이미지 표시를 유지한다.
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
  if (position?.formatUrl) {
    return (
      <FormattedPosting
        path={position.formatUrl}
        sourceUrl={link}
        title={position.name}
        fallback={
          position.content || position.imageUrl ? (
            <PositionContent {...props} position={{ ...position, formatUrl: undefined }} />
          ) : undefined
        }
      />
    );
  }
  const source = (
    <p className="mt-2 flex items-center justify-end gap-1 text-xs text-[#8a8c95]">
      채용 사이트의 공고 원문을 그대로 가져왔습니다.
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-0.5 text-[#5c5e68] underline underline-offset-2 hover:text-[#0e7596]"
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
          <p className="mb-3 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-xs leading-5 text-[#5c5e68]">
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
          className="mx-auto block h-auto max-w-full rounded-md border border-[#ececea]"
        />
        <figcaption className="mt-2 flex items-center justify-end gap-1 text-xs text-[#8a8c95]">
          채용 사이트의 공고 원문 화면입니다.
          {link && (
            <a
              href={link}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-0.5 text-[#5c5e68] underline underline-offset-2 hover:text-[#0e7596]"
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
    <div className="flex flex-col items-start gap-2 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-3 text-[13px] text-[#5c5e68]">
      <p role="status" aria-live="polite">
        {loading
          ? "공고 원문을 불러오는 중입니다…"
          : preparing
            ? "상세 요강 원문을 준비하고 있습니다."
            : CONTENT_MESSAGE[status === "ok" ? "pending" : status]}
      </p>
      {!loading && preparing && (
        <p className="max-w-md text-xs leading-5">
          원문이 준비되면 자동으로 표시됩니다. 기다리는 동안 채용 사이트에서도 확인할 수 있습니다.
        </p>
      )}
      {!loading && (preparing || status === "pending" || status === "error") && (
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="text-xs font-medium text-[#1c1d22] underline underline-offset-4"
        >
          원문 다시 확인
        </button>
      )}
      {link && !loading && (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-9 items-center rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          채용 사이트에서 보기
        </a>
      )}
    </div>
  );
}
