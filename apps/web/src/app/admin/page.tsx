import type { Metadata } from "next";
import { AdminHomeMenu } from "@/features/admin/components/AdminHomeMenu";

export const metadata: Metadata = {
  title: "관리자",
};

/** SC-25 관리자 홈. 대시보드 수치는 후속 범위라 메뉴 바로가기만 둔다. */
export default function AdminHomePage() {
  return (
    <section className="px-6 py-8">
      <p className="text-xs font-medium text-muted-foreground">SC-25</p>
      <h1 className="mt-1 text-2xl font-bold text-navy">관리자 홈</h1>
      <AdminHomeMenu />
    </section>
  );
}
