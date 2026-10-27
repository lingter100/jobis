"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

/** SC-37 관리자 로그인. 관리자 계정만 받는다. */
export function AdminLoginForm() {
  const router = useRouter();
  const { adminLogin } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const admin = await adminLogin({
        email: String(form.get("email") || ""),
        password: String(form.get("password") || ""),
      });
      router.replace(admin.passwordChangeRequired ? ROUTES.adminPassword : ROUTES.admin);
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : "인증 서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="w-full max-w-[400px] rounded-2xl border border-[#e5e5e5] bg-white p-8 text-left shadow-sm">
      <h1 className="text-2xl font-bold text-navy">잡이스 관리자</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        발급받은 관리자 계정으로 로그인해 주세요.
      </p>
      <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
        <label className="block text-sm font-medium text-[#333]">
          이메일
          <Input
            name="email"
            type="email"
            autoComplete="username"
            maxLength={255}
            required
            className="mt-2 h-12"
          />
        </label>
        <label className="block text-sm font-medium text-[#333]">
          비밀번호
          <Input
            name="password"
            type="password"
            autoComplete="current-password"
            maxLength={64}
            required
            className="mt-2 h-12"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-12 w-full text-base">
          {pending ? "확인 중..." : "로그인"}
        </Button>
      </form>
    </section>
  );
}
