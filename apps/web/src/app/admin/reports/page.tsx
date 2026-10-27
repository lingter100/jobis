import type { Metadata } from "next";

import { AdminPlaceholder } from "@/features/admin/components/AdminPlaceholder";

export const metadata: Metadata = {
  title: "신고 관리 | 관리자",
};

export default function AdminReportsPage() {
  return (
    <AdminPlaceholder
      screenId="SC-34"
      title="신고 관리"
      description="커뮤니티 신고를 확인하고 숨김·복구·조치 없음으로 처리해요."
    />
  );
}
