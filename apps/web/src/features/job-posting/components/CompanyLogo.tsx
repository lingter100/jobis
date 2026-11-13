"use client";

import { useState } from "react";
import { companyLogoSource, normalizeCompanyName } from "../company-logo";
import { AI_API_URL } from "../api";
import { cn } from "@/lib/utils";

type CompanyLogoProps = {
  companyName: string;
  logoUrl?: string | null;
  className?: string;
};

/** 기존 기업정보의 로고를 재사용하고 미보유·로드 실패 시 기업명으로 대체한다. */
export function CompanyLogo({ companyName, logoUrl, className }: CompanyLogoProps) {
  const remote =
    logoUrl && /^\/api\/v1\/company-logos\/[0-9a-f]{64}\.(?:png|svg)$/.test(logoUrl)
      ? `${AI_API_URL}${logoUrl}`
      : undefined;
  const fallback = companyLogoSource(companyName);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const src = [remote, fallback].find((source) => source && !failedSources.includes(source));
  const showImage = !!src;
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md bg-[#f1f1ee] font-semibold text-[#1c1d22]",
        showImage && "bg-white p-1",
        className,
      )}
    >
      {showImage ? (
        // 정적 export에서 기존 로컬 이미지 원본을 표시한다.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={80}
          height={48}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain"
          onError={() => src && setFailedSources((previous) => [...previous, src])}
        />
      ) : (
        (normalizeCompanyName(companyName) || companyName).slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
