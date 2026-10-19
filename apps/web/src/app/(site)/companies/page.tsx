import type { Metadata } from "next";

import { CompanyExplorer } from "@/features/company/components/CompanyExplorer";

export const metadata: Metadata = {
  title: "기업정보",
};

export default function CompaniesPage() {
  return (
    <div className="flex flex-1 flex-col">
      <CompanyExplorer />
    </div>
  );
}
