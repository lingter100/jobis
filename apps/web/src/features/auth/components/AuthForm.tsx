"use client";

import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

type AuthMode = "login" | "signup";

export function AuthForm() {
  const router = useRouter();
  const { login, signup, status, user } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  if (status === "authenticated" && user) {
    return (
      <section className="mx-auto w-full max-w-[460px] rounded-2xl border border-[#e5e5e5] bg-white p-8 text-center shadow-sm">
        <h1 className="text-2xl font-semibold text-navy">이미 로그인되어 있습니다</h1>
        <p className="mt-3 text-sm text-[#666]">
          {user.nickname}님 · {user.email}
        </p>
        <Button asChild className="mt-7 h-12 w-full text-base">
          <Link href={ROUTES.home}>홈으로 이동</Link>
        </Button>
      </section>
    );
  }

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorMessage("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setPending(true);

    const form = new FormData(event.currentTarget);
    try {
      if (mode === "signup") {
        await signup({
          email: String(form.get("email") || ""),
          password: String(form.get("password") || ""),
          nickname: String(form.get("nickname") || ""),
          termsAgreed: form.get("termsAgreed") === "on",
          privacyAgreed: form.get("privacyAgreed") === "on",
        });
      } else {
        await login({
          email: String(form.get("email") || ""),
          password: String(form.get("password") || ""),
        });
      }
      router.push(ROUTES.home);
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-[460px] rounded-2xl border border-[#e5e5e5] bg-white p-6 shadow-sm sm:p-8">
      <div
        className="grid grid-cols-2 rounded-lg bg-[#f5f5f5] p-1"
        role="tablist"
        aria-label="인증 방식"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => switchMode("login")}
          className={`rounded-md py-2.5 text-sm font-semibold ${mode === "login" ? "bg-white text-primary shadow-sm" : "text-[#777]"}`}
        >
          로그인
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => switchMode("signup")}
          className={`rounded-md py-2.5 text-sm font-semibold ${mode === "signup" ? "bg-white text-primary shadow-sm" : "text-[#777]"}`}
        >
          회원가입
        </button>
      </div>

      <div className="mt-7">
        <h1 className="text-2xl font-semibold text-navy">
          {mode === "login" ? "잡이스 로그인" : "잡이스 회원가입"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#777]">
          {mode === "login"
            ? "가입한 이메일과 비밀번호를 입력해 주세요."
            : "회원 정보는 서버에서 안전하게 관리합니다."}
        </p>
      </div>

      <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
        {mode === "signup" && (
          <label className="block text-sm font-medium text-[#333]">
            닉네임
            <Input
              name="nickname"
              autoComplete="nickname"
              minLength={2}
              maxLength={30}
              required
              className="mt-2 h-12"
              placeholder="2~30자"
            />
          </label>
        )}

        <label className="block text-sm font-medium text-[#333]">
          이메일
          <Input
            name="email"
            type="email"
            autoComplete="email"
            maxLength={255}
            required
            className="mt-2 h-12"
            placeholder="name@example.com"
          />
        </label>

        <label className="block text-sm font-medium text-[#333]">
          비밀번호
          <Input
            name="password"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={8}
            maxLength={64}
            required
            className="mt-2 h-12"
            placeholder={mode === "signup" ? "영문·숫자·특수문자 포함 8~64자" : "비밀번호"}
          />
        </label>

        {mode === "signup" && (
          <div className="space-y-3 rounded-lg border border-[#eee] bg-[#fafafa] p-4 text-sm text-[#555]">
            <label className="flex items-start gap-2">
              <input
                name="termsAgreed"
                type="checkbox"
                required
                className="mt-1 size-4 accent-primary"
              />
              <span>이용약관에 동의합니다. (필수)</span>
            </label>
            <label className="flex items-start gap-2">
              <input
                name="privacyAgreed"
                type="checkbox"
                required
                className="mt-1 size-4 accent-primary"
              />
              <span>개인정보 수집·이용에 동의합니다. (필수)</span>
            </label>
          </div>
        )}

        {errorMessage && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </p>
        )}

        {status === "unavailable" && !errorMessage && (
          <p role="status" className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            인증 서버 상태를 확인하지 못했습니다. 서버 실행 여부를 확인해 주세요.
          </p>
        )}

        <Button
          type="submit"
          disabled={pending || status === "loading"}
          className="h-12 w-full text-base"
        >
          {pending ? "처리 중..." : mode === "login" ? "로그인" : "가입하고 로그인"}
        </Button>
      </form>
    </section>
  );
}
