"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ROUTES } from "@/constants/routes";
import { useIsDesktop } from "@/lib/desktop";

/**
 * 데스크톱 앱은 웹 화면의 첫 주소(/)를 시작 화면으로 연다.
 * 앱 안에서는 다운로드 안내가 필요 없으므로 앱 홈으로 바로 옮긴다.
 */
export function DesktopHomeRedirect() {
  const isDesktop = useIsDesktop();
  const router = useRouter();
  useEffect(() => {
    if (isDesktop) router.replace(ROUTES.home);
  }, [isDesktop, router]);
  return null;
}
