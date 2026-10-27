import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "관리자 로그인 | 관리자",
};

export default function AdminLoginPage() {
  return (
    <AdminPlaceholder
      screenId="SC-37"
      title="관리자 로그인"
      description="관리자 계정 이메일과 비밀번호로 로그인해요."
    />
  );
}
