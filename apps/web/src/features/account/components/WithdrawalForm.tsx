"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { accountApi, accountErrorMessage, type AccountProfile } from "@/features/account/api";
import { AccountSecurityCard } from "@/features/account/components/PasswordChangeForm";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { GoogleSignInButton } from "@/features/auth/components/GoogleSignInButton";

const CONFIRMATION = "회원 탈퇴";

export function WithdrawalForm() {
  const { status, user, refresh } = useAuth();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    if (status !== "authenticated" || !user) return;
    const controller = new AbortController();
    accountApi.profile(controller.signal).then(
      (loaded) => {
        if (loaded.id === user.id) setProfile(loaded);
      },
      (cause) => {
        if (!controller.signal.aborted) setError(accountErrorMessage(cause));
      },
    );
    return () => controller.abort();
  }, [status, user]);

  useEffect(() => () => request.current?.abort(), []);

  const withdraw = useCallback(
    async (payload: { password?: string; googleCredential?: string }) => {
      if (pending || confirmation !== CONFIRMATION) {
        setError(`탈퇴하려면 '${CONFIRMATION}'를 정확히 입력해 주세요.`);
        return;
      }
      const controller = new AbortController();
      request.current = controller;
      setPending(true);
      setError("");
      try {
        await accountApi.withdraw({ ...payload, confirmation }, controller.signal);
        setCompleted(true);
        await refresh();
      } catch (cause) {
        if (!controller.signal.aborted) setError(accountErrorMessage(cause));
      } finally {
        if (request.current === controller) request.current = null;
        setPending(false);
      }
    },
    [confirmation, pending, refresh],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await withdraw({ password });
  }

  if (completed) {
    return (
      <AccountSecurityCard title="회원 탈퇴 완료">
        <p className="text-[13px] leading-6 text-[#5c5e68]">
          인증 정보와 개인 자료 접근을 제거하고 모든 세션을 종료했습니다.
        </p>
        <Button asChild className="mt-5 h-9">
          <Link href={ROUTES.home}>홈으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  if (status === "loading") {
    return (
      <AccountSecurityCard title="회원 탈퇴">
        <p role="status" className="text-[13px] text-[#5c5e68]">
          로그인 상태를 확인하는 중...
        </p>
      </AccountSecurityCard>
    );
  }

  if (status === "unavailable") {
    return (
      <AccountSecurityCard title="로그인 상태를 확인하지 못했어요">
        <p role="alert" className="text-[13px] leading-6 text-[#5c5e68]">
          서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.
        </p>
        <Button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await refresh();
            setRetrying(false);
          }}
          className="mt-5 h-9"
        >
          {retrying ? "확인 중..." : "다시 시도"}
        </Button>
      </AccountSecurityCard>
    );
  }

  if (status !== "authenticated") {
    return (
      <AccountSecurityCard title="로그인이 필요합니다">
        <Button asChild className="h-9">
          <Link href={ROUTES.auth}>로그인으로 이동</Link>
        </Button>
      </AccountSecurityCard>
    );
  }

  const hasLocalPassword = profile?.loginMethods.includes("LOCAL") ?? false;

  return (
    <AccountSecurityCard title="회원 탈퇴">
      <div className="space-y-1.5 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-3 text-[13px] leading-6 text-[#b0452f]">
        <p>
          경험·자소서·지원용 이력·자동 입력 기록·관심 공고·알림·지원 양식·첨부 원본과 로그인 연결을
          삭제합니다.
        </p>
        <p>문의는 바로 삭제하지 않고 ‘회원 탈퇴’로 종료한 뒤 30일 뒤 삭제합니다.</p>
        <p>
          커뮤니티 글·댓글과 신고 기록은 서비스 안전을 위해 탈퇴 회원으로 비식별화하여 보존합니다.
        </p>
        <p>암호화 파일은 즉시 접근을 차단하고 삭제 실패 시 서버가 다시 시도합니다.</p>
        <p>이 브라우저에 저장된 맞춤 공고 추천 조건은 탈퇴해도 삭제되지 않습니다.</p>
        <p>
          남은 멤버십 이용권은 탈퇴로 환불되지 않습니다. 환불 조건을 만족하면 탈퇴 전에 먼저 환불해
          주세요.
        </p>
        <p>탈퇴 전 자료 내보내기는 제공하지 않습니다.</p>
      </div>

      <label className="mt-5 block text-[13px] font-medium text-[#5c5e68]">
        확인을 위해 ‘{CONFIRMATION}’ 입력
        <Input
          value={confirmation}
          onChange={(event) => {
            setConfirmation(event.target.value);
            setError("");
          }}
          autoComplete="off"
          className="mt-1.5 h-9"
        />
      </label>

      {profile === null && !error && (
        <p className="mt-4 text-[13px] text-[#5c5e68]">계정 확인 중...</p>
      )}

      {profile && hasLocalPassword && (
        <form className="mt-5 space-y-4" onSubmit={submit}>
          <label className="block text-[13px] font-medium text-[#5c5e68]">
            현재 비밀번호 재확인
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              minLength={8}
              maxLength={64}
              required
              className="mt-1.5 h-9"
            />
          </label>
          <Button
            type="submit"
            variant="destructive"
            disabled={pending || confirmation !== CONFIRMATION}
            className="h-9"
          >
            {pending ? "탈퇴 처리 중..." : "계정과 개인 자료 삭제"}
          </Button>
        </form>
      )}

      {profile && !hasLocalPassword && (
        <div className="mt-5">
          <p className="mb-3 text-[13px] text-[#5c5e68]">
            연결된 Google 계정을 다시 확인해 주세요.
          </p>
          <GoogleSignInButton
            action="link"
            disabled={pending || confirmation !== CONFIRMATION}
            onCredential={(credential) => withdraw({ googleCredential: credential })}
            onUnavailable={setError}
          />
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
        >
          {error}
        </p>
      )}
    </AccountSecurityCard>
  );
}
