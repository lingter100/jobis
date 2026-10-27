import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "문의 관리 | 관리자",
};

export default function AdminInquiriesPage() {
  return (
    <AdminPlaceholder
      screenId="SC-30"
      title="문의 관리"
      description="문의를 확인하고 상태를 바꾸며 답변해요."
    />
  );
}
