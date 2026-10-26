import type { Metadata } from "next";

import { BlockListView } from "@/features/community/components/BlockListView";

export const metadata: Metadata = {
  title: "차단한 사용자",
};

export default function CommunityBlocksPage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[768px] px-4 pt-8 pb-16 lg:px-0 lg:pb-20">
        <BlockListView />
      </div>
    </div>
  );
}
