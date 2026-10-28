"use client";

import { useState } from "react";
import { companyLogoSource, normalizeCompanyName } from "../company-logo";
import { cn } from "@/lib/utils";

type CompanyLogoProps = {
  companyName: string;
  className?: string;
};

/** 기존 기업정보의 로고를 재사용하고 미보유·로드 실패 시 기업명으로 대체한다. */
export function CompanyLogo({ companyName, className }: CompanyLogoProps) {
  const src = companyLogoSource(companyName);
  const [failedSource, setFailedSource] = useState<string>();
  const showImage = src && failedSource !== src;
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-md bg-ivory font-bold text-navy",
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
          onError={() => setFailedSource(src)}
        />
      ) : (
        (normalizeCompanyName(companyName) || companyName).slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
