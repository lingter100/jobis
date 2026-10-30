"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError, authApi } from "@/features/auth/api";
import { PasswordResetCard } from "@/features/auth/components/PasswordResetCard";

export function PasswordResetRequestForm() {
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      await authApi.requestPasswordReset(String(form.get("email") || ""));
      setCompleted(true);
    } catch (cause) {
      setError(
        cause instanceof AuthApiError
          ? cause.message
          : "요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  }

  if (completed) {
    return (
      <PasswordResetCard title="메일 발송 안내">
        <p role="status" className="mt-4 text-sm leading-6 text-[#555]">
          입력한 이메일로 로그인 가능한 Jobis 로컬 계정이 있다면 비밀번호 재설정 메일을 보냈습니다.
        </p>
        <p className="mt-3 rounded-lg bg-[#f7f8fa] px-4 py-3 text-sm leading-6 text-[#666]">
          존재하지 않는 이메일이거나 Google 로그인만 사용하는 계정이어도 계정 보호를 위해 같은
          안내를 표시합니다. 메일함과 스팸함을 확인해 주세요.
        </p>
        <Button asChild className="mt-6 h-11 w-full">
          <Link href={ROUTES.auth}>로그인 화면으로 이동</Link>
        </Button>
      </PasswordResetCard>
    );
  }

  return (
    <PasswordResetCard title="비밀번호 찾기">
      <p className="mt-3 text-sm leading-6 text-[#666]">
        가입할 때 사용한 이메일을 입력해 주세요. 비밀번호를 재설정할 수 있는 경우에만 메일을
        보냅니다.
      </p>
      <form className="mt-6 space-y-5" onSubmit={submit}>
        <label className="block text-sm font-medium text-[#333]">
          이메일
          <Input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={255}
            required
            autoFocus
            className="mt-2 h-12"
            placeholder="name@example.com"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-12 w-full text-base">
          {pending ? "요청 중..." : "재설정 메일 받기"}
        </Button>
        <Button asChild variant="outline" className="h-12 w-full text-base">
          <Link href={ROUTES.auth}>로그인으로 돌아가기</Link>
        </Button>
      </form>
    </PasswordResetCard>
  );
}
