"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError, authApi, type FoundAccount } from "@/features/auth/api";
import { PasswordResetCard } from "@/features/auth/components/PasswordResetCard";

const LOGIN_METHOD_LABELS: Record<FoundAccount["loginMethods"][number], string> = {
  LOCAL: "이메일·비밀번호",
  GOOGLE: "Google",
};

/** 이름·휴대폰 번호로 가입 이메일을 찾는다. 번호를 인증하지 않아 가린 이메일만 보여 준다 (ADR-0089). */
export function FindEmailForm() {
  const [pending, setPending] = useState(false);
  const [accounts, setAccounts] = useState<FoundAccount[] | null>(null);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      const result = await authApi.findEmail(
        String(form.get("realName") || ""),
        String(form.get("phoneNumber") || ""),
      );
      setAccounts(result.accounts);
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

  if (accounts) {
    return (
      <PasswordResetCard title="아이디 찾기 결과">
        {accounts.length === 0 ? (
          <div role="status" className="mt-4 space-y-3 text-sm leading-6 text-[#555]">
            <p>입력한 이름과 휴대폰 번호로 가입한 계정을 찾지 못했습니다.</p>
            <p className="rounded-lg bg-[#f7f8fa] px-4 py-3 text-[#666]">
              가입할 때 이름·휴대폰 번호를 입력하지 않았다면 찾을 수 없습니다. 가입 이메일이
              떠오르면 비밀번호 찾기로 다시 로그인할 수 있어요.
            </p>
          </div>
        ) : (
          <>
            <p role="status" className="mt-4 text-sm leading-6 text-[#555]">
              일치하는 계정 {accounts.length}개를 찾았습니다. 개인정보 보호를 위해 이메일 일부를
              가렸습니다.
            </p>
            <ul className="mt-4 space-y-2">
              {accounts.map((account) => (
                <li
                  key={account.maskedEmail + account.loginMethods.join()}
                  className="rounded-lg border border-[#e5e5e5] px-4 py-3"
                >
                  <p className="font-semibold text-navy">{account.maskedEmail}</p>
                  <p className="mt-1 text-xs text-[#777]">
                    로그인 방법:{" "}
                    {account.loginMethods.map((method) => LOGIN_METHOD_LABELS[method]).join(", ") ||
                      "-"}
                  </p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs leading-5 text-[#777]">
              Google로만 가입한 계정은 비밀번호가 없으니 Google로 로그인해 주세요.
            </p>
          </>
        )}
        <div className="mt-6 space-y-3">
          <Button asChild className="h-11 w-full">
            <Link href={ROUTES.auth}>로그인 화면으로 이동</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 w-full">
            <Link href={ROUTES.forgotPassword}>비밀번호 찾기</Link>
          </Button>
          <Button asChild variant="outline" className="h-11 w-full">
            <Link href={ROUTES.support("faq")}>고객센터 FAQ</Link>
          </Button>
        </div>
      </PasswordResetCard>
    );
  }

  return (
    <PasswordResetCard title="아이디 찾기">
      <p className="mt-3 text-sm leading-6 text-[#666]">
        가입할 때 입력한 이름과 휴대폰 번호를 입력해 주세요. 일치하는 계정의 이메일을 일부 가려서
        알려 드립니다.
      </p>
      <form className="mt-6 space-y-5" onSubmit={submit}>
        <label className="block text-sm font-medium text-[#333]">
          이름
          <Input
            name="realName"
            autoComplete="name"
            maxLength={50}
            required
            autoFocus
            className="mt-2 h-12"
            placeholder="홍길동"
          />
        </label>
        <label className="block text-sm font-medium text-[#333]">
          휴대폰 번호
          <Input
            name="phoneNumber"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            maxLength={20}
            required
            className="mt-2 h-12"
            placeholder="010-1234-5678"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-12 w-full text-base">
          {pending ? "찾는 중..." : "아이디 찾기"}
        </Button>
        <Button asChild variant="outline" className="h-12 w-full text-base">
          <Link href={ROUTES.auth}>로그인으로 돌아가기</Link>
        </Button>
      </form>
    </PasswordResetCard>
  );
}
