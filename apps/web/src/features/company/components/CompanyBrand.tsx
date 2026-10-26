"use client";

import { useState } from "react";
import logos from "@/features/company/data/company-logos.json";

const officialLogos: Readonly<Record<string, { src: string }>> = logos;

function normalized(name: string) {
  return name.replace(/주식회사|\(주\)|㈜|\s/g, "").toLowerCase();
}

function homepageIcons(website?: string | null): string[] {
  if (!website) return [];
  try {
    const url = new URL(website);
    const host = url.hostname;
    // 브라우저에서도 로컬 주소·IP·비 HTTP 주소를 이미지 출처로 사용하지 않는다.
    if (
      !/^https?:$/.test(url.protocol) ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host) ||
      /\.(localhost|local|internal|test|invalid)$/i.test(host) ||
      url.username ||
      url.password ||
      (url.port && !["80", "443"].includes(url.port))
    )
      return [];
    url.protocol = "https:";
    return ["/favicon.ico", "/favicon.png", "/apple-touch-icon.png"].map(
      (path) => `${url.origin}${path}`,
    );
  } catch {
    return [];
  }
}

export function CompanyBrand({
  companyId,
  name,
  website,
  featured = false,
  tone = "bg-accent text-primary",
}: {
  companyId: string;
  name: string;
  website?: string | null;
  featured?: boolean;
  tone?: string;
}) {
  const logo = Object.hasOwn(officialLogos, companyId) ? officialLogos[companyId] : undefined;
  const candidates = [...(logo ? [logo.src] : []), ...homepageIcons(website)];
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const src = candidates.find((candidate) => !failedSources.includes(candidate));
  const showImage = !!src;
  return (
    <span
      aria-hidden
      className={`${featured ? "size-20 shrink-0" : "mb-2 h-10 w-20 max-w-full"} flex items-center justify-center rounded ${showImage ? "bg-white" : `font-bold ${tone}`} ${featured ? "text-3xl" : "text-lg"}`}
    >
      {showImage ? (
        // 공식 원본 로고와 홈페이지 아이콘을 정적 export에서 표시한다.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          width={80}
          height={featured ? 64 : 40}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className={`${featured ? "max-h-16" : "max-h-9"} h-full w-full object-contain`}
          onError={() => src && setFailedSources((previous) => [...previous, src])}
        />
      ) : (
        normalized(name)
          .replace(/^\([^)]*\)/, "")
          .slice(0, 1)
          .toUpperCase()
      )}
    </span>
  );
}
