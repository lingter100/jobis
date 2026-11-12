"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { adminErrorMessage } from "@/features/admin/api";
import { adminMemberApi } from "@/features/admin/member-api";

/**
 * 가린 회원 이메일과 [보기]·[가리기] (ADR-0087). 조회 기록을 남길 수 있게 [보기]를 누를 때마다 서버에서 받고, 화면을 벗어나면
 * 다시 가려진다. 회원 상세와 신고 관리가 함께 쓴다.
 */
export function RevealableEmail({
  memberId,
  maskedEmail,
  size = "sm",
}: {
  memberId: number;
  maskedEmail: string;
  size?: "sm" | "xs";
}) {
  const [email, setEmail] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const reveal = async () => {
    setPending(true);
    setError("");
    try {
      setEmail((await adminMemberApi.email(memberId)).email);
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="break-all">{email ?? maskedEmail}</span>
      {email === null ? (
        <Button variant="outline" size={size} disabled={pending} onClick={() => void reveal()}>
          보기
        </Button>
      ) : (
        <Button variant="ghost" size={size} onClick={() => setEmail(null)}>
          가리기
        </Button>
      )}
      {error && <span className="text-xs text-[#b0452f]">{error}</span>}
    </span>
  );
}
