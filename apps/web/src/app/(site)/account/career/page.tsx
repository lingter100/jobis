import type { Metadata } from "next";

import { CareerManagementForm } from "@/features/account/components/CareerManagementForm";

export const metadata: Metadata = {
  title: "이력 · 관심기업 관리",
};

export default function AccountCareerPage() {
  return <CareerManagementForm />;
}
