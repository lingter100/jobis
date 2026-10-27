import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "FAQ 관리 | 관리자",
};

export default function AdminFaqsPage() {
  return (
    <AdminPlaceholder
      screenId="SC-31"
      title="FAQ 관리"
      description="FAQ 항목을 작성하고 순서와 게시 여부를 정해요."
    />
  );
}
