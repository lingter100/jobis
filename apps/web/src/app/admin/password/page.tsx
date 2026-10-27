import type { Metadata } from "next";

import { AdminPasswordForm } from "@/features/admin/components/AdminPasswordForm";

export const metadata: Metadata = {
  title: "비밀번호 변경 | 관리자",
};

export default function AdminPasswordPage() {
  return <AdminPasswordForm />;
}
