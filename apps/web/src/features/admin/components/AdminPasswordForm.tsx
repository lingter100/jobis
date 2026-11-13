"use client";

import { type FormEvent, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError, authApi } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";

/**
 * SC-38 관리자 비밀번호 변경. initial은 첫 로그인 강제 변경(바꾸기 전에는 서버가 다른 관리자 기능을 막는다)이고 끝나면 관리자
 * 홈으로 간다. change는 내 계정 화면의 평소 변경이며 그 자리에서 완료를 알린다.
 */
export function AdminPasswordForm({ mode = "initial" }: { mode?: "initial" | "change" }) {
  const router = useRouter();
  const { refresh } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const initial = mode === "initial";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setDone(false);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const newPassword = String(form.get("newPassword") || "");
    if (newPassword !== String(form.get("confirmPassword") || "")) {
      setError("새 비밀번호와 확인 값이 같지 않아요.");
      return;
    }

    setPending(true);
    try {
      await authApi.changeAdminPassword({
        currentPassword: String(form.get("currentPassword") || ""),
        newPassword,
      });
      if (initial) {
        await refresh();
        router.replace(ROUTES.admin);
      } else {
        formElement.reset();
        setDone(true);
      }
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
    <section
      className={
        initial
          ? "w-full max-w-[400px] rounded-md border border-[#ececea] bg-white p-8 text-left"
          : "w-full"
      }
    >
      {initial ? (
        <>
          <h1 className="text-[15px] font-semibold text-navy">비밀번호 변경</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            발급받은 초기 비밀번호를 바꿔야 관리자 기능을 쓸 수 있어요.
          </p>
        </>
      ) : (
        <h2 className="text-[15px] font-semibold text-navy">비밀번호 변경</h2>
      )}
      <form className="mt-6 space-y-5" onSubmit={handleSubmit}>
        <label className="block text-sm font-medium text-[#1c1d22]">
          {initial ? "현재(초기) 비밀번호" : "현재 비밀번호"}
          <Input
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            maxLength={64}
            required
            className="mt-2 h-12"
          />
        </label>
        <label className="block text-sm font-medium text-[#1c1d22]">
          새 비밀번호
          <Input
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={64}
            required
            className="mt-2 h-12"
            placeholder="영문·숫자·특수문자 포함 8~64자"
          />
        </label>
        <label className="block text-sm font-medium text-[#1c1d22]">
          새 비밀번호 확인
          <Input
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={64}
            required
            className="mt-2 h-12"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-md bg-[#fbeeea] px-4 py-3 text-sm text-[#b0452f]">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="rounded-md bg-[#eaf5f1] px-4 py-3 text-sm text-navy">
            비밀번호를 바꿨어요. 다른 기기의 로그인을 종료했어요.
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-12 w-full text-sm">
          {pending ? "변경 중..." : "비밀번호 변경"}
        </Button>
      </form>
    </section>
  );
}
