import type { Metadata } from "next";

import { PasswordResetRequestForm } from "@/features/auth/components/PasswordResetRequestForm";

export const metadata: Metadata = {
  title: "비밀번호 찾기",
};

export default function ForgotPasswordPage() {
  return <PasswordResetRequestForm />;
}
