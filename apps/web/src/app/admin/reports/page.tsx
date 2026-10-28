import type { Metadata } from "next";

import { AdminReportManager } from "@/features/admin/components/AdminReportManager";

export const metadata: Metadata = {
  title: "신고 관리 | 관리자",
};

export default function AdminReportsPage() {
  return <AdminReportManager />;
}
