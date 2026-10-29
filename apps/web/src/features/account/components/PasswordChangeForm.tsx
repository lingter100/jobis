"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { accountApi, accountErrorMessage } from "@/features/account/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

export function PasswordChangeForm() {
  const { status, refresh } = useAuth();
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const currentPassword = String(form.get("currentPassword") || "");
    const newPassword = String(form.get("newPassword") || "");
    const confirmation = String(form.get("confirmation") || "");
    setError("");
    if (newPassword !== confirmation) {
      setError("새 비밀번호 확인이 일치하지 않습니다.");
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    try {
      await accountApi.changePassword(currentPassword, newPassword, controller.signal);
      setCompleted(true);
      await refresh();
    } catch (cause) {
      if (!controller.signal.aborted) setError(accountErrorMessage(cause));
    } finally {
      if (request.current === controller) request.current = null;
      setPending(false);
    }
  }

  if (completed) {
    return (
      <AccountSecurityCard title="비밀번호 변경 완료">
        <p className="text-sm leading-6 text-[#555]">
          모든 로그인 세션을 종료했습니다. 새 비밀번호로 다시 로그인해 주세요.
        </p>
        <Button asChild className="mt-6 h-11 w-full">
          <Link href={ROUTES.auth}>로그인으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  if (status !== "authenticated") {
    return (
      <AccountSecurityCard title="로그인이 필요합니다">
        <Button asChild className="mt-2 h-11 w-full">
          <Link href={ROUTES.auth}>로그인으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  return (
    <AccountSecurityCard title="비밀번호 변경">
      <p className="text-sm leading-6 text-[#666]">
        변경이 완료되면 현재 브라우저를 포함한 모든 기기에서 로그아웃됩니다.
      </p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <PasswordInput
          name="currentPassword"
          label="현재 비밀번호"
          autoComplete="current-password"
        />
        <PasswordInput name="newPassword" label="새 비밀번호" autoComplete="new-password" />
        <PasswordInput name="confirmation" label="새 비밀번호 확인" autoComplete="new-password" />
        <p className="text-xs leading-5 text-[#777]">
          공백 없이 8~64자, 영문·숫자·특수문자를 모두 포함해야 합니다.
        </p>
        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-11 w-full">
          {pending ? "변경 중..." : "비밀번호 변경"}
        </Button>
      </form>
    </AccountSecurityCard>
  );
}

function PasswordInput({
  name,
  label,
  autoComplete,
}: {
  name: string;
  label: string;
  autoComplete: string;
}) {
  return (
    <label className="block text-sm font-medium text-[#333]">
      {label}
      <Input
        name={name}
        type="password"
        autoComplete={autoComplete}
        minLength={8}
        maxLength={64}
        required
        className="mt-2 h-11"
      />
    </label>
  );
}

export function AccountSecurityCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-16">
      <section className="w-full max-w-[520px] rounded-xl border border-[#ddd] bg-white p-6 shadow-sm sm:p-8">
        <h1 className="mb-4 text-xl font-bold text-[#222]">{title}</h1>
        {children}
      </section>
    </div>
  );
}
