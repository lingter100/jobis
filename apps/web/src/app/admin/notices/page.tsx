import type { Metadata } from "next";

import { AdminNoticeManager } from "@/features/admin/components/AdminNoticeManager";

export const metadata: Metadata = {
  title: "공지사항 관리 | 관리자",
};

export default function AdminNoticesPage() {
  return <AdminNoticeManager />;
}
