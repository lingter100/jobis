import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { RecommendBoard } from "@/features/company-recommend/components/RecommendBoard";
import { RecommendHero } from "@/features/company-recommend/components/RecommendHero";

export const metadata: Metadata = {
  title: "전공별 기업 추천 TOP 100",
};

export default function RecommendCompanyPage() {
  return (
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="기업 추천" />
      <RecommendHero />
      <RecommendBoard />
    </div>
  );
}
