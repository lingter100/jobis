import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "회원 관리 | 관리자",
};

export default function AdminUsersPage() {
  return (
    <AdminPlaceholder
      screenId="SC-29"
      title="회원 관리"
      description="회원을 검색하고 이용 정지·해제해요."
    />
  );
}
