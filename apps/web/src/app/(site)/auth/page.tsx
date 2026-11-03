import type { Metadata } from "next";

import { AuthForm } from "@/features/auth/components/AuthForm";

export const metadata: Metadata = {
  title: "회원가입 · 로그인",
};

export default function AuthPage() {
  return (
    <div className="flex flex-1 items-start bg-[#f8fafc] px-4 py-6 sm:py-8">
      <AuthForm />
    </div>
  );
}
