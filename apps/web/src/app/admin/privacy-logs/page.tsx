import type { Metadata } from "next";

import { AdminPrivacyLogViewer } from "@/features/admin/components/AdminPrivacyLogViewer";

export const metadata: Metadata = {
  title: "개인정보 조회 기록 | 관리자",
};

export default function AdminPrivacyLogsPage() {
  return <AdminPrivacyLogViewer />;
}
