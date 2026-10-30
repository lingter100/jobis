import type { Metadata } from "next";

import { AdminAccountManager } from "@/features/admin/components/AdminAccountManager";

export const metadata: Metadata = {
  title: "관리자 계정 관리 | 관리자",
};

export default function AdminAccountsPage() {
  return <AdminAccountManager />;
}
