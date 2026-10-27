import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "공지사항 관리 | 관리자",
};

export default function AdminNoticesPage() {
  return (
    <AdminPlaceholder
      screenId="SC-31"
      title="공지사항 관리"
      description="공지를 작성하고 게시하거나 내려요."
    />
  );
}
