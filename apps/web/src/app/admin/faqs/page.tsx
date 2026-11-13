import type { Metadata } from "next";

import { AdminFaqManager } from "@/features/admin/components/AdminFaqManager";

export const metadata: Metadata = {
  title: "FAQ 관리 | 관리자",
};

export default function AdminFaqsPage() {
  return <AdminFaqManager />;
}
