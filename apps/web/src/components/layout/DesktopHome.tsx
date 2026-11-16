"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { ROUTES } from "@/constants/routes";
import { DEMO } from "@/features/application-status/demo";
import { useIsDesktop } from "@/lib/desktop";

/** PC 앱(과 시험 빌드)에서는 첫 화면 대신 오늘 할 일을 연다. 웹에서는 아무것도 하지 않는다. */
export function DesktopHome() {
  const desktop = useIsDesktop();
  const router = useRouter();
  useEffect(() => {
    if (desktop || DEMO) router.replace(ROUTES.inProgress);
  }, [desktop, router]);
  return null;
}
