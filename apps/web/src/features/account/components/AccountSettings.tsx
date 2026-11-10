"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleAlert, KeyRound, ShieldCheck, UserRoundX } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import {
  accountApi,
  accountErrorMessage,
  type AccountLoginMethod,
  type AccountProfile,
  type EmailVerificationRequestResult,
} from "@/features/account/api";
import { AccountIdentityForm } from "@/features/account/components/AccountIdentityForm";
import { MembershipCard } from "@/features/membership/components/MembershipCard";
import { useAuth } from "@/features/auth/components/AuthProvider";

const CARD =
  "w-full max-w-[600px] rounded-2xl border border-[#e1e7ed] bg-white px-5 py-6 shadow-sm md:px-8 md:py-8";

const LOGIN_METHOD_LABELS: Record<AccountLoginMethod, string> = {
  LOCAL: "이메일·비밀번호",
  GOOGLE: "Google",
};

type VerificationDelivery = EmailVerificationRequestResult & { memberId: number };

function verificationStorageKey(memberId: number) {
  return `jobis.email-verification.${memberId}`;
}

function loadVerificationDelivery(memberId: number): VerificationDelivery | null {
  try {
    const stored = window.sessionStorage.getItem(verificationStorageKey(memberId));
    if (!stored) return null;
    const delivery = JSON.parse(stored) as EmailVerificationRequestResult;
    if (
      !delivery.expiresAt ||
      !delivery.resendAvailableAt ||
      !Number.isFinite(Date.parse(delivery.expiresAt)) ||
      !Number.isFinite(Date.parse(delivery.resendAvailableAt))
    ) {
      return null;
    }
    return { memberId, ...delivery };
  } catch {
    return null;
  }
}

function saveVerificationDelivery(delivery: VerificationDelivery) {
  try {
    window.sessionStorage.setItem(
      verificationStorageKey(delivery.memberId),
      JSON.stringify({
        expiresAt: delivery.expiresAt,
        resendAvailableAt: delivery.resendAvailableAt,
      }),
    );
  } catch {
    // 저장소는 새로고침 뒤 카운트다운 복원용이며 발송 성공 여부에는 영향을 주지 않는다.
  }
}

function clearVerificationDelivery(memberId: number) {
  try {
    window.sessionStorage.removeItem(verificationStorageKey(memberId));
  } catch {
    // 저장소를 사용할 수 없어도 서버의 인증 상태를 그대로 표시한다.
  }
}

/** 내 계정: 서버의 현재 회원 정보와 인증 수단을 조회하고 닉네임 변경을 저장한다. */
export function AccountSettings() {
  const { status, user, refresh } = useAuth();
  const [authRetrying, setAuthRetrying] = useState(false);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [nickname, setNickname] = useState("");
  const [loadFailure, setLoadFailure] = useState<{
    memberId: number;
    message: string;
  } | null>(null);
  const [saveFeedback, setSaveFeedback] = useState<{
    memberId: number;
    type: "error" | "success";
    message: string;
  } | null>(null);
  const [savingMemberId, setSavingMemberId] = useState<number | null>(null);
  const [verificationPendingMemberId, setVerificationPendingMemberId] = useState<number | null>(
    null,
  );
  const [verificationFeedback, setVerificationFeedback] = useState<{
    memberId: number;
    type: "error" | "success";
    message: string;
  } | null>(null);
  const [verificationDelivery, setVerificationDelivery] = useState<VerificationDelivery | null>(
    null,
  );
  const [verificationClock, setVerificationClock] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const saveRequest = useRef<{ memberId: number; controller: AbortController } | null>(null);
  const verificationRequest = useRef<{
    memberId: number;
    controller: AbortController;
  } | null>(null);
  const userId = user?.id ?? null;

  useEffect(() => {
    const memberId = userId;
    return () => {
      if (saveRequest.current?.memberId === memberId) {
        saveRequest.current.controller.abort();
        saveRequest.current = null;
      }
      if (verificationRequest.current?.memberId === memberId) {
        verificationRequest.current.controller.abort();
        verificationRequest.current = null;
      }
    };
  }, [userId]);

  useEffect(() => {
    if (status !== "authenticated" || userId === null) return;
    const controller = new AbortController();
    const memberId = userId;
    accountApi.profile(controller.signal).then(
      (loaded) => {
        if (loaded.id !== memberId) {
          setLoadFailure({
            memberId,
            message: "현재 로그인한 계정과 응답이 일치하지 않습니다. 다시 로그인해 주세요.",
          });
          return;
        }
        setProfile(loaded);
        setNickname(loaded.nickname);
        if (loaded.emailVerified) {
          clearVerificationDelivery(memberId);
          setVerificationDelivery(null);
        } else {
          setVerificationDelivery(loadVerificationDelivery(memberId));
          setVerificationClock(Date.now());
        }
        setLoadFailure(null);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadFailure({ memberId, message: accountErrorMessage(error) });
        }
      },
    );
    return () => controller.abort();
  }, [reloadKey, status, userId]);

  useEffect(() => {
    if (!verificationDelivery) return;
    const resendAvailableAt = Date.parse(verificationDelivery.resendAvailableAt);
    if (!Number.isFinite(resendAvailableAt)) return;
    const tick = () => {
      const now = Date.now();
      setVerificationClock(now);
      if (now >= resendAvailableAt) window.clearInterval(interval);
    };
    const interval = window.setInterval(tick, 1_000);
    tick();
    return () => window.clearInterval(interval);
  }, [verificationDelivery]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || savingMemberId === profile.id) return;
    const memberId = profile.id;
    const normalized = nickname.trim();
    setSaveFeedback(null);
    if (normalized.length < 2 || normalized.length > 30) {
      setSaveFeedback({
        memberId,
        type: "error",
        message: "닉네임은 공백을 제외하고 2자 이상 30자 이하여야 합니다.",
      });
      return;
    }
    const controller = new AbortController();
    saveRequest.current = { memberId, controller };
    setSavingMemberId(memberId);
    try {
      const updated = await accountApi.updateNickname(normalized, controller.signal);
      if (updated.id !== memberId) return;
      setProfile(updated);
      setNickname(updated.nickname);
      setSaveFeedback({ memberId, type: "success", message: "닉네임을 저장했습니다." });
      await refresh();
    } catch (error) {
      setSaveFeedback({ memberId, type: "error", message: accountErrorMessage(error) });
    } finally {
      if (saveRequest.current?.controller === controller) {
        saveRequest.current = null;
      }
      setSavingMemberId((current) => (current === memberId ? null : current));
    }
  }

  async function requestEmailVerification() {
    if (!profile || verificationPendingMemberId === profile.id) return;
    const memberId = profile.id;
    const controller = new AbortController();
    verificationRequest.current = { memberId, controller };
    setVerificationPendingMemberId(memberId);
    setVerificationFeedback(null);
    try {
      const result = await accountApi.requestEmailVerification(controller.signal);
      const delivery = { memberId, ...result };
      setVerificationDelivery(delivery);
      setVerificationClock(Date.now());
      saveVerificationDelivery(delivery);
      setVerificationFeedback({
        memberId,
        type: "success",
        message: "인증 메일을 보냈습니다. 메일의 링크는 만료 전까지 한 번만 사용할 수 있습니다.",
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        setVerificationFeedback({
          memberId,
          type: "error",
          message: accountErrorMessage(error),
        });
      }
    } finally {
      if (verificationRequest.current?.controller === controller) {
        verificationRequest.current = null;
      }
      setVerificationPendingMemberId((current) => (current === memberId ? null : current));
    }
  }

  if (status === "loading") {
    return <AccountLoading />;
  }

  if (status === "unavailable") {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-20">
        <section className={`${CARD} text-center`}>
          <CircleAlert aria-hidden className="mx-auto size-8 text-[#e5484d]" />
          <h1 className="mt-4 text-xl font-bold text-[#222]">로그인 상태를 확인하지 못했어요</h1>
          <p className="mt-3 text-sm text-[#777]" role="alert">
            서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.
          </p>
          <button
            type="button"
            disabled={authRetrying}
            onClick={async () => {
              setAuthRetrying(true);
              await refresh();
              setAuthRetrying(false);
            }}
            className="mt-6 h-11 rounded-md bg-primary px-6 font-semibold text-white disabled:bg-[#bbb]"
          >
            {authRetrying ? "확인 중..." : "다시 시도"}
          </button>
        </section>
      </div>
    );
  }

  if (status !== "authenticated" || !user) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-20">
        <section className={`${CARD} text-center`}>
          <h1 className="text-xl font-bold text-[#222]">로그인이 필요합니다</h1>
          <p className="mt-3 text-sm text-[#777]">내 계정 정보는 로그인 후 확인할 수 있습니다.</p>
          <Link
            href={ROUTES.auth}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-md bg-primary px-6 font-semibold text-white"
          >
            회원가입/로그인
          </Link>
        </section>
      </div>
    );
  }

  if (!profile || profile.id !== user.id) {
    const loadingError = loadFailure?.memberId === user.id ? loadFailure.message : "";
    if (!loadingError) return <AccountLoading />;
    return (
      <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-20">
        <section className={`${CARD} text-center`}>
          <CircleAlert aria-hidden className="mx-auto size-8 text-[#e5484d]" />
          <h1 className="mt-4 text-xl font-bold text-[#222]">계정 정보를 불러오지 못했습니다</h1>
          <p className="mt-3 text-sm text-[#777]" role="alert">
            {loadingError}
          </p>
          <button
            type="button"
            onClick={() => {
              setLoadFailure(null);
              setReloadKey((value) => value + 1);
            }}
            className="mt-6 h-11 rounded-md bg-primary px-6 font-semibold text-white"
          >
            다시 시도
          </button>
        </section>
      </div>
    );
  }

  const hasLocalPassword = profile.loginMethods.includes("LOCAL");
  const hasGoogleLogin = profile.loginMethods.includes("GOOGLE");
  const nicknameChanged = nickname.trim() !== profile.nickname;
  const saving = savingMemberId === profile.id;
  const verificationPending = verificationPendingMemberId === profile.id;
  const currentVerificationDelivery =
    verificationDelivery?.memberId === profile.id ? verificationDelivery : null;
  const resendRemainingSeconds = currentVerificationDelivery
    ? Math.max(
        0,
        Math.ceil(
          (Date.parse(currentVerificationDelivery.resendAvailableAt) - verificationClock) / 1_000,
        ),
      )
    : 0;
  const currentVerificationFeedback =
    verificationFeedback?.memberId === profile.id ? verificationFeedback : null;
  const saveError =
    saveFeedback?.memberId === profile.id && saveFeedback.type === "error"
      ? saveFeedback.message
      : "";
  const saveMessage =
    saveFeedback?.memberId === profile.id && saveFeedback.type === "success"
      ? saveFeedback.message
      : "";

  return (
    <div className="flex flex-1 flex-col items-center gap-6 bg-[#fafafa] px-4 pt-6 pb-20">
      <section aria-labelledby="account-info-heading" className={CARD}>
        <h1
          id="account-info-heading"
          className="mb-6 text-2xl font-bold tracking-tight text-[#243746]"
        >
          내 계정
        </h1>

        <div>
          <h2 className="font-semibold text-[#333]">이메일</h2>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[#222]">{profile.email}</span>
            <span
              className={`rounded-full px-2 py-1 text-xs font-semibold ${
                profile.emailVerified ? "bg-primary/10 text-primary" : "bg-[#f2f2f2] text-[#777]"
              }`}
            >
              {profile.emailVerified ? "인증됨" : "미인증"}
            </span>
          </div>
          {!profile.emailVerified && (
            <div className="mt-3">
              <p className="text-sm text-[#777]">
                현재 이메일로 일회용 인증 링크를 보내 소유 여부를 확인합니다.
              </p>
              <button
                type="button"
                disabled={verificationPending || resendRemainingSeconds > 0}
                onClick={requestEmailVerification}
                className="mt-3 inline-flex h-10 items-center justify-center rounded-md border border-primary px-4 text-sm font-semibold text-primary disabled:cursor-not-allowed disabled:opacity-60"
              >
                {verificationPending
                  ? "발송 중..."
                  : resendRemainingSeconds > 0
                    ? `재발송까지 ${resendRemainingSeconds}초`
                    : currentVerificationDelivery
                      ? "인증 메일 재발송"
                      : "인증 메일 보내기"}
              </button>
              {currentVerificationFeedback && (
                <p
                  role={currentVerificationFeedback.type === "error" ? "alert" : "status"}
                  className={`mt-2 text-sm ${
                    currentVerificationFeedback.type === "error" ? "text-red-700" : "text-primary"
                  }`}
                >
                  {currentVerificationFeedback.message}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-7">
          <h2 className="font-semibold text-[#333]">로그인 방식</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {profile.loginMethods.map((method) => (
              <span
                key={method}
                className="rounded-full border border-[#ddd] bg-[#fafafa] px-3 py-1.5 text-sm text-[#333]"
              >
                {LOGIN_METHOD_LABELS[method]}
              </span>
            ))}
          </div>
          {hasLocalPassword && !hasGoogleLogin && (
            <>
              <Link
                href={ROUTES.auth}
                className="mt-3 inline-flex h-10 items-center justify-center rounded-md border border-primary px-4 text-sm font-semibold text-primary"
              >
                Google 계정 연결
              </Link>
              <p className="mt-2 text-xs text-[#777]">
                로그인 화면에서 현재 비밀번호를 확인한 뒤 연결해요.
              </p>
            </>
          )}
        </div>

        <form className="mt-7" onSubmit={handleSubmit}>
          <label htmlFor="account-nickname" className="font-semibold text-[#333]">
            닉네임
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="account-nickname"
              value={nickname}
              onChange={(event) => {
                setNickname(event.target.value);
                setSaveFeedback(null);
              }}
              minLength={2}
              maxLength={30}
              autoComplete="nickname"
              className="h-11 min-w-0 flex-1 rounded-lg border border-[#d8e2eb] px-3 text-base text-[#344054] outline-none focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
            <button
              type="submit"
              disabled={!nicknameChanged || saving}
              className="h-11 rounded-md bg-primary px-5 font-semibold text-white disabled:cursor-not-allowed disabled:bg-[#bbb]"
            >
              {saving ? "저장 중..." : "변경 저장"}
            </button>
          </div>
          <p className="mt-2 text-xs text-[#777]">공백을 제외하고 2~30자로 입력해 주세요.</p>
          {saveError && (
            <p className="mt-2 text-sm text-red-700" role="alert">
              {saveError}
            </p>
          )}
          {saveMessage && (
            <p className="mt-2 text-sm text-primary" role="status">
              {saveMessage}
            </p>
          )}
        </form>

        <AccountIdentityForm key={profile.id} profile={profile} onSaved={setProfile} />
      </section>

      <MembershipCard memberId={profile.id} />

      <section aria-labelledby="account-security-heading" className={CARD}>
        <h2 id="account-security-heading" className="text-xl font-bold text-[#222]">
          보안 설정
        </h2>
        <div className="mt-6 rounded-lg border border-[#eee] px-4 py-4">
          <div className="flex items-start gap-3">
            <KeyRound aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-[#333]">비밀번호</h3>
              <p className="mt-1 text-sm text-[#777]">
                {hasLocalPassword
                  ? hasGoogleLogin
                    ? "이메일·비밀번호와 Google 로그인이 연결된 계정입니다. Jobis 로컬 비밀번호는 별도로 변경할 수 있습니다."
                    : "현재 비밀번호를 확인하고 모든 로그인 세션을 종료한 뒤 변경합니다."
                  : "Google 전용 계정에는 변경할 자체 비밀번호가 없습니다."}
              </p>
            </div>
          </div>
          {hasLocalPassword ? (
            <Link
              href={ROUTES.accountPassword}
              className="mt-4 inline-flex h-10 items-center justify-center rounded-md border border-primary px-4 text-sm font-semibold text-primary"
            >
              비밀번호 변경
            </Link>
          ) : (
            <span className="mt-4 inline-flex h-10 items-center text-sm text-[#999]">
              비밀번호 변경 대상 아님
            </span>
          )}
        </div>
        <p className="mt-4 flex items-start gap-2 rounded-md bg-[#f5f8ff] px-3 py-3 text-sm text-[#555]">
          <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          Google 연결은 이메일이 아니라 검증된 Google 계정 식별자로 관리합니다.
        </p>
      </section>

      <section aria-labelledby="account-delete-heading" className={CARD}>
        <h2 id="account-delete-heading" className="text-xl font-bold text-[#222]">
          회원 탈퇴
        </h2>
        <div className="mt-5 flex items-start gap-3">
          <UserRoundX aria-hidden className="mt-0.5 size-5 shrink-0 text-[#e5484d]" />
          <p className="text-sm leading-relaxed text-[#555]">
            탈퇴 전에 계정과 중앙 개인 자료·파일·사이트 세션에 미치는 영향을 확인해야 합니다.
          </p>
        </div>
        <Link
          href={ROUTES.accountWithdrawal}
          className="mt-5 inline-flex h-10 items-center justify-center rounded-md border border-[#e5484d] px-4 text-sm font-semibold text-[#c4373b]"
        >
          회원 탈퇴
        </Link>
      </section>
    </div>
  );
}

function AccountLoading() {
  return (
    <div className="flex flex-1 justify-center bg-[#fafafa] px-4 pt-6 pb-20">
      <div
        aria-label="계정 정보 불러오는 중"
        className="h-80 w-full max-w-[600px] animate-pulse rounded-lg bg-[#eee]"
      />
    </div>
  );
}
