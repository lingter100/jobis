import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { JobsTabs } from "@/features/application-status/components/JobsBoard";
import { RecommendWorkspace } from "@/features/recommend/components/RecommendWorkspace";

export const metadata: Metadata = {
  title: "맞춤 공고 추천",
};

export default function RecommendPage() {
  return (
    <div className="flex flex-1 flex-col">
      <PageHead title="공고 담기">
        <JobsTabs on="추천" />
      </PageHead>
      <RecommendWorkspace />
    </div>
  );
}
