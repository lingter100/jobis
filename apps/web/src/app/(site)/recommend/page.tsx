import type { Metadata } from "next";

import { RecommendWorkspace } from "@/features/recommend/components/RecommendWorkspace";

export const metadata: Metadata = {
  title: "맞춤 공고 추천",
};

export default function RecommendPage() {
  return (
    <div className="flex flex-1 flex-col">
      <RecommendWorkspace />
    </div>
  );
}
