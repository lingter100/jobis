import type { Metadata } from "next";

import { AdminAiUsageViewer } from "@/features/admin/components/AdminAiUsageViewer";

export const metadata: Metadata = {
  title: "AI 이용 현황 | 관리자",
};

export default function AdminAiUsagePage() {
  return <AdminAiUsageViewer />;
}
