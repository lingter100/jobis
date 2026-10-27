import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "관리자 계정 관리 | 관리자",
};

export default function AdminAccountsPage() {
  return (
    <AdminPlaceholder
      screenId="SC-39"
      title="관리자 계정 관리"
      description="관리자 계정을 발급하고 이용 중지해요."
    />
  );
}
