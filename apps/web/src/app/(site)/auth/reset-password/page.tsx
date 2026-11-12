import { Suspense } from "react";
import type { Metadata } from "next";

import { PasswordResetForm } from "@/features/auth/components/PasswordResetForm";

export const metadata: Metadata = {
  title: "비밀번호 재설정",
};

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="flex flex-1 bg-white" />}>
      <PasswordResetForm />
    </Suspense>
  );
}
