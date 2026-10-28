import type { Metadata } from "next";

import { PasswordChangeForm } from "@/features/account/components/PasswordChangeForm";

export const metadata: Metadata = {
  title: "비밀번호 변경",
};

export default function AccountPasswordPage() {
  return <PasswordChangeForm />;
}
