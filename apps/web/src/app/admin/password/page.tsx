import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "비밀번호 변경 | 관리자",
};

export default function AdminPasswordPage() {
  return (
    <AdminPlaceholder
      screenId="SC-38"
      title="비밀번호 변경"
      description="첫 로그인 때 발급받은 초기 비밀번호를 바꿔요."
    />
  );
}
