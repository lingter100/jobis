import { Suspense } from "react";
import type { Metadata } from "next";

import { AdminMemberDetailView } from "@/features/admin/components/AdminMemberDetailView";

export const metadata: Metadata = {
  title: "회원 상세 | 관리자",
};

export default function AdminUserViewPage() {
  return (
    // 회원 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <AdminMemberDetailView />
    </Suspense>
  );
}
