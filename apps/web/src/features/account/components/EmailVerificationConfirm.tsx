"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { AccountApiError, accountApi, accountErrorMessage } from "@/features/account/api";
import { AccountSecurityCard } from "@/features/account/components/PasswordChangeForm";
import { useAuth } from "@/features/auth/components/AuthProvider";

type VerificationOutcome = "completed" | "expired" | "invalid" | "already-used";

export function EmailVerificationConfirm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const { status, refresh } = useAuth();
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<VerificationOutcome | null>(null);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function confirm() {
    if (!token || pending) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError("");
    try {
      await accountApi.confirmEmailVerification(token, controller.signal);
      setOutcome("completed");
      if (status === "authenticated") await refresh();
    } catch (cause) {
      if (!controller.signal.aborted) {
        if (cause instanceof AccountApiError) {
          const errorOutcome: Partial<Record<string, VerificationOutcome>> = {
            EMAIL_VERIFICATION_TOKEN_EXPIRED: "expired",
            INVALID_EMAIL_VERIFICATION_TOKEN: "invalid",
            EMAIL_VERIFICATION_TOKEN_ALREADY_USED: "already-used",
          };
          const nextOutcome = errorOutcome[cause.code];
          if (nextOutcome) {
            setOutcome(nextOutcome);
            return;
          }
        }
        setError(accountErrorMessage(cause));
      }
    } finally {
      if (request.current === controller) request.current = null;
      setPending(false);
    }
  }

  if (!token) return <VerificationResult outcome="invalid" />;
  if (outcome) return <VerificationResult outcome={outcome} />;

  return (
    <AccountSecurityCard title="이메일 인증">
      <p className="text-[13px] leading-6 text-[#5c5e68]">
        이메일 인증은 아래 버튼을 누를 때 완료됩니다. 링크는 한 번만 사용할 수 있습니다.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}
      <Button disabled={pending} onClick={confirm} className="mt-5 h-9">
        {pending ? "인증 중..." : "이메일 인증 완료"}
      </Button>
    </AccountSecurityCard>
  );
}

const VERIFICATION_RESULTS: Record<
  VerificationOutcome,
  { title: string; message: string; action: string }
> = {
  completed: {
    title: "이메일 인증 완료",
    message: "현재 이메일의 소유 확인이 완료되었습니다. 계정의 인증 상태도 갱신했습니다.",
    action: "내 계정으로 이동",
  },
  expired: {
    title: "인증 링크 만료",
    message: "이메일 인증 링크의 사용 시간이 지났습니다. 내 계정에서 인증 메일을 다시 보내 주세요.",
    action: "내 계정에서 재발송",
  },
  invalid: {
    title: "잘못된 인증 링크",
    message:
      "인증 링크가 올바르지 않습니다. 메일의 전체 링크를 다시 확인하거나 새 인증 메일을 요청해 주세요.",
    action: "내 계정으로 이동",
  },
  "already-used": {
    title: "이미 사용한 인증 링크",
    message: "이미 처리된 인증 링크입니다. 내 계정에서 현재 인증 상태를 확인해 주세요.",
    action: "내 계정으로 이동",
  },
};

function VerificationResult({ outcome }: { outcome: VerificationOutcome }) {
  const result = VERIFICATION_RESULTS[outcome];
  return (
    <AccountSecurityCard title={result.title}>
      <p className="text-[13px] leading-6 text-[#5c5e68]">{result.message}</p>
      <Button asChild className="mt-5 h-9">
        <Link href={ROUTES.account}>{result.action}</Link>
      </Button>
    </AccountSecurityCard>
  );
}
