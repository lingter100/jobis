import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { CompanyExplorer } from "@/features/company/components/CompanyExplorer";

export const metadata: Metadata = {
  title: "기업정보",
};

export default function CompaniesPage() {
  return (
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="기업정보" />
      <CompanyExplorer />
    </div>
  );
}
