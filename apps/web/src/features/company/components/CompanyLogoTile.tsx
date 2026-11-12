import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import type { CompanySummary } from "@/features/company/types";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";

/** 로고 + 기업명 타일. 기업 상세 화면이 생기기 전까지 준비 중 화면으로 연결한다. */
export function CompanyLogoTile({ company }: { company: CompanySummary }) {
  return (
    <Link
      href={ROUTES.comingSoon}
      className="flex h-[100px] flex-col items-center justify-center border border-[#ececea] bg-white px-2 hover:bg-[#f6f6f4]"
    >
      <CompanyLogo companyName={company.name} className="mb-2 h-12 w-16 text-[15px]" />
      <span className="max-w-full truncate text-sm text-[#1c1d22]">{company.name}</span>
    </Link>
  );
}
