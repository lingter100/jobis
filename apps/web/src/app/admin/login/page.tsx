import type { Metadata } from "next";

import { AdminLoginForm } from "@/features/admin/components/AdminLoginForm";

export const metadata: Metadata = {
  title: "관리자 로그인 | 관리자",
};

export default function AdminLoginPage() {
  return <AdminLoginForm />;
}
