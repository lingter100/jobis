"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError, authApi } from "@/features/auth/api";
import { PasswordResetCard } from "@/features/auth/components/PasswordResetCard";

type ResetOutcome = "completed" | "expired" | "invalid";

export function PasswordResetForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") || "";
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<ResetOutcome | null>(token ? null : "invalid");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token || pending) return;
    const form = new FormData(event.currentTarget);
    const newPassword = String(form.get("newPassword") || "");
    const confirmation = String(form.get("passwordConfirmation") || "");
    if (newPassword !== confirmation) {
      setError("새 비밀번호와 확인 입력이 일치하지 않습니다.");
      return;
    }

    setPending(true);
    setError("");
    try {
      await authApi.completePasswordReset(token, newPassword);
      setOutcome("completed");
    } catch (cause) {
      if (cause instanceof AuthApiError) {
        if (cause.code === "PASSWORD_RESET_TOKEN_EXPIRED") {
          setOutcome("expired");
          return;
        }
        if (
          cause.code === "INVALID_PASSWORD_RESET_TOKEN" ||
          cause.code === "PASSWORD_RESET_TOKEN_ALREADY_USED"
        ) {
          setOutcome("invalid");
          return;
        }
        setError(cause.message);
      } else {
        setError("비밀번호를 재설정하지 못했습니다. 잠시 후 다시 시도해 주세요.");
      }
    } finally {
      setPending(false);
    }
  }

  if (outcome) return <PasswordResetResult outcome={outcome} />;

  return (
    <PasswordResetCard title="새 비밀번호 설정">
      <p className="mt-3 text-[13px] leading-6 text-[#5c5e68]">
        새 비밀번호는 공백 없이 8~64자이며 영문·숫자·특수문자를 모두 포함해야 합니다.
      </p>
      <form className="mt-5 space-y-4" onSubmit={submit}>
        <label className="block text-[13px] font-medium text-[#5c5e68]">
          새 비밀번호
          <Input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={64}
            required
            autoFocus
            className="mt-1.5 h-9"
          />
        </label>
        <label className="block text-[13px] font-medium text-[#5c5e68]">
          새 비밀번호 확인
          <Input
            name="passwordConfirmation"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={64}
            required
            className="mt-1.5 h-9"
          />
        </label>
        {error && (
          <p
            role="alert"
            className="rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
          >
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-9 w-full">
          {pending ? "변경 중..." : "비밀번호 재설정"}
        </Button>
      </form>
    </PasswordResetCard>
  );
}

const RESULTS: Record<
  ResetOutcome,
  { title: string; message: string; action: string; href: string }
> = {
  completed: {
    title: "비밀번호 재설정 완료",
    message: "새 비밀번호를 저장하고 기존 로그인 세션을 모두 종료했습니다. 다시 로그인해 주세요.",
    action: "로그인 화면으로 이동",
    href: ROUTES.auth,
  },
  expired: {
    title: "재설정 링크 만료",
    message: "비밀번호 재설정 링크의 사용 시간이 지났습니다. 새 메일을 요청해 주세요.",
    action: "재설정 메일 다시 요청",
    href: ROUTES.forgotPassword,
  },
  invalid: {
    title: "잘못된 재설정 링크",
    message: "링크가 올바르지 않거나 이미 사용되었습니다. 새 비밀번호 재설정 메일을 요청해 주세요.",
    action: "재설정 메일 다시 요청",
    href: ROUTES.forgotPassword,
  },
};

function PasswordResetResult({ outcome }: { outcome: ResetOutcome }) {
  const result = RESULTS[outcome];
  return (
    <PasswordResetCard title={result.title}>
      <p className="mt-4 text-[13px] leading-6 text-[#5c5e68]">{result.message}</p>
      <Button asChild className="mt-5 h-9 w-full">
        <Link href={result.href}>{result.action}</Link>
      </Button>
    </PasswordResetCard>
  );
}
