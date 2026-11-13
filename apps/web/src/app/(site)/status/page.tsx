import type { Metadata } from "next";

import { StatusTable } from "@/features/application-status/components/ApplicationBoard";

export const metadata: Metadata = { title: "지원 현황" };

export default function StatusPage() {
  return <StatusTable />;
}
