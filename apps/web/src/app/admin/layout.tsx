import { AdminShell } from "@/features/admin/components/AdminShell";

/** 관리자 영역. 사용자 헤더·푸터 없이 관리자 전용 틀을 쓴다 (ADR-0071). */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
