"use client";

import { PcAccountActions } from "@/components/layout/PcAccountActions";
import { PcGuestActions } from "@/components/layout/PcGuestActions";
import { useAuth } from "@/features/auth/components/AuthProvider";

export function PcAuthActions() {
  const { status, user } = useAuth();

  if (status === "loading") {
    return (
      <div
        className="h-8 w-28 animate-pulse rounded bg-[#f1f1f1]"
        aria-label="로그인 상태 확인 중"
      />
    );
  }

  return status === "authenticated" && user ? (
    <PcAccountActions member={user} />
  ) : (
    <PcGuestActions />
  );
}
