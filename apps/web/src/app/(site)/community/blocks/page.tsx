import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { BlockListView } from "@/features/community/components/BlockListView";

export const metadata: Metadata = {
  title: "차단한 사용자",
};

export default function CommunityBlocksPage() {
  return (
    <div className="flex-1 bg-white">
      <PageHead title="커뮤니티" />
      <div className="w-full max-w-[768px] px-5 pt-5 pb-16">
        <BlockListView />
      </div>
    </div>
  );
}
