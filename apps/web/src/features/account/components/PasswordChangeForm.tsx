"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHead } from "@/components/layout/PageHead";
import { ROUTES } from "@/constants/routes";
import { accountApi, accountErrorMessage } from "@/features/account/api";
import {
  resolvePasswordChangeAccess,
  type PasswordChangeAccess,
} from "@/features/account/password-access";
import { useAuth } from "@/features/auth/components/AuthProvider";

export function PasswordChangeForm() {
  const { status, user, refresh } = useAuth();
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const [profileState, setProfileState] = useState<{
    memberId: number;
    access: PasswordChangeAccess | null;
    error: string;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const request = useRef<AbortController | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => () => request.current?.abort(), []);

  useEffect(() => {
    if (status !== "authenticated" || userId === null) return;

    const controller = new AbortController();
    const memberId = userId;
    accountApi.profile(controller.signal).then(
      (profile) => {
        if (profile.id !== memberId) {
          setProfileState({
            memberId,
            access: null,
            error: "현재 로그인한 계정과 응답이 일치하지 않습니다. 다시 로그인해 주세요.",
          });
          return;
        }
        setProfileState({
          memberId,
          access: resolvePasswordChangeAccess(profile.loginMethods),
          error: "",
        });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted) {
          setProfileState({ memberId, access: null, error: accountErrorMessage(cause) });
        }
      },
    );
    return () => controller.abort();
  }, [reloadKey, status, userId]);

  const currentProfileState = profileState?.memberId === userId ? profileState : null;
  const access = currentProfileState?.access ?? null;
  const profileError = currentProfileState?.error ?? "";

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
        <p className="text-[13px] leading-6 text-[#5c5e68]">
          모든 로그인 세션을 종료했습니다. 새 비밀번호로 다시 로그인해 주세요.
        </p>
        <Button asChild className="mt-5 h-9">
          <Link href={ROUTES.auth}>로그인으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  if (status === "loading" || (status === "authenticated" && !access && !profileError)) {
    return (
      <AccountSecurityCard title="계정 정보 확인 중">
        <p role="status" className="text-[13px] leading-6 text-[#5c5e68]">
          비밀번호 변경 가능 여부를 확인하고 있습니다.
        </p>
      </AccountSecurityCard>
    );
  }

  if (status !== "authenticated") {
    return (
      <AccountSecurityCard title="로그인이 필요합니다">
        <Button asChild className="mt-3 h-9">
          <Link href={ROUTES.auth}>로그인으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  if (profileError) {
    return (
      <AccountSecurityCard title="계정 정보를 확인하지 못했습니다">
        <p role="alert" className="text-[13px] leading-6 text-[#b0452f]">
          {profileError}
        </p>
        <Button
          type="button"
          variant="outline"
          className="mt-5 h-9"
          onClick={() => {
            setProfileState(null);
            setReloadKey((value) => value + 1);
          }}
        >
          다시 시도
        </Button>
      </AccountSecurityCard>
    );
  }

  if (access === "google-only") {
    return (
      <AccountSecurityCard title="Jobis 비밀번호가 없는 계정입니다">
        <p className="text-[13px] leading-6 text-[#5c5e68]">
          이 계정은 Google 로그인만 사용하므로 변경할 Jobis 비밀번호가 없습니다.
        </p>
        <p className="mt-3 text-[13px] leading-6 text-[#5c5e68]">
          Google 비밀번호는 Google 계정에서 관리되며 Jobis에서는 변경할 수 없습니다.
        </p>
        <Button asChild variant="outline" className="mt-5 h-9">
          <Link href={ROUTES.account}>내 계정으로 돌아가기</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  if (access === "unavailable") {
    return (
      <AccountSecurityCard title="비밀번호 변경을 사용할 수 없습니다">
        <p className="text-[13px] leading-6 text-[#5c5e68]">
          이 계정에서 사용할 수 있는 로그인 방식을 확인하지 못했습니다. 내 계정에서 로그인 방식을
          다시 확인해 주세요.
        </p>
        <Button asChild variant="outline" className="mt-5 h-9">
          <Link href={ROUTES.account}>내 계정으로 돌아가기</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  return (
    <AccountSecurityCard title="비밀번호 변경">
      {access === "linked" && (
        <p
          role="note"
          className="mb-4 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] leading-6 text-[#5c5e68]"
        >
          로컬+Google 연결 계정입니다. 여기서는 Jobis 로컬 비밀번호만 변경하며 Google 계정
          비밀번호에는 영향을 주지 않습니다.
        </p>
      )}
      <p className="text-[13px] leading-6 text-[#5c5e68]">
        변경이 완료되면 현재 브라우저를 포함한 모든 기기에서 로그아웃됩니다.
      </p>
      <form className="mt-5 space-y-4" onSubmit={submit}>
        <PasswordInput
          name="currentPassword"
          label="현재 비밀번호"
          autoComplete="current-password"
        />
        <PasswordInput name="newPassword" label="새 비밀번호" autoComplete="new-password" />
        <PasswordInput name="confirmation" label="새 비밀번호 확인" autoComplete="new-password" />
        <p className="text-xs leading-5 text-[#5c5e68]">
          공백 없이 8~64자, 영문·숫자·특수문자를 모두 포함해야 합니다.
        </p>
        {error && (
          <p
            role="alert"
            className="rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
          >
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-9">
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
    <label className="block text-[13px] font-medium text-[#5c5e68]">
      {label}
      <Input
        name={name}
        type="password"
        autoComplete={autoComplete}
        minLength={8}
        maxLength={64}
        required
        className="mt-1.5 h-9"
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
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="내 계정" />
      <section className="w-full max-w-[480px] px-5 pt-6 pb-20">
        <h2 className="mb-3 text-[15px] font-semibold text-[#1c1d22]">{title}</h2>
        {children}
      </section>
    </div>
  );
}
