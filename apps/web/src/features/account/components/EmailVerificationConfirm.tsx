"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { accountApi, accountErrorMessage } from "@/features/account/api";
import { AccountSecurityCard } from "@/features/account/components/PasswordChangeForm";

export function EmailVerificationConfirm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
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
      setCompleted(true);
    } catch (cause) {
      if (!controller.signal.aborted) setError(accountErrorMessage(cause));
    } finally {
      if (request.current === controller) request.current = null;
      setPending(false);
    }
  }

  if (completed) {
    return (
      <AccountSecurityCard title="이메일 인증 완료">
        <p className="text-sm text-[#555]">현재 이메일의 소유 확인이 완료되었습니다.</p>
        <Button asChild className="mt-6 h-11 w-full">
          <Link href={ROUTES.account}>내 계정으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  return (
    <AccountSecurityCard title="이메일 인증">
      <p className="text-sm leading-6 text-[#555]">
        이메일 인증은 아래 버튼을 누를 때 완료됩니다. 링크는 한 번만 사용할 수 있습니다.
      </p>
      {!token && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          인증 토큰이 없습니다. 내 계정에서 인증 메일을 다시 요청해 주세요.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <Button disabled={!token || pending} onClick={confirm} className="mt-6 h-11 w-full">
        {pending ? "인증 중..." : "이메일 인증 완료"}
      </Button>
    </AccountSecurityCard>
  );
}
