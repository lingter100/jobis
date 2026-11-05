import type { Metadata } from "next";

import { AdminMyAccount } from "@/features/admin/components/AdminMyAccount";

export const metadata: Metadata = {
  title: "내 계정 | 관리자",
};

export default function AdminMePage() {
  return <AdminMyAccount />;
}
