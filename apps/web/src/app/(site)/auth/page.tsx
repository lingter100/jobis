import type { Metadata } from "next";

import { AuthForm } from "@/features/auth/components/AuthForm";

export const metadata: Metadata = {
  title: "회원가입 · 로그인",
};

export default function AuthPage() {
  return (
    <div className="flex flex-1 items-start bg-white px-5 py-12 sm:py-16">
      <AuthForm />
    </div>
  );
}
