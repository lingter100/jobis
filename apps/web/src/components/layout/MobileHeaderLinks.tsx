"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { MOBILE_HEADER_LINKS } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";

/** 모바일 헤더 바로가기. 현재 화면의 링크를 진하게 표시한다. */
export function MobileHeaderLinks() {
  const pathname = usePathname();
  const current = pathname.split("/")[1];

  return (
    <nav aria-label="바로가기" className="ml-3 flex items-center gap-3">
      {MOBILE_HEADER_LINKS.map((link) => {
        const isActive = link.href !== ROUTES.comingSoon && link.href.split("/")[1] === current;
        return (
          <Link
            key={link.label}
            href={link.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "text-sm leading-[19px] font-semibold text-[#999]",
              isActive && "text-[#1e1e1e]",
            )}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}
