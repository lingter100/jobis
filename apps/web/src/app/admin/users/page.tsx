import { Suspense } from "react";
import type { Metadata } from "next";

import { AdminMemberManager } from "@/features/admin/components/AdminMemberManager";

export const metadata: Metadata = {
  title: "회원 관리 | 관리자",
};

export default function AdminUsersPage() {
  return (
    // 신고 관리에서 넘어온 회원(?memberId=)을 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <AdminMemberManager />
    </Suspense>
  );
}
