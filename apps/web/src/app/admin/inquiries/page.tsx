import type { Metadata } from "next";

import { AdminInquiryManager } from "@/features/admin/components/AdminInquiryManager";

export const metadata: Metadata = {
  title: "문의 관리 | 관리자",
};

export default function AdminInquiriesPage() {
  return <AdminInquiryManager />;
}
