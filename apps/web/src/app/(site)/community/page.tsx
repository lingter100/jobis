import { Suspense } from "react";
import type { Metadata } from "next";

import { CommunityFeed } from "@/features/community/components/CommunityFeed";
import { CommunitySidebar } from "@/features/community/components/CommunitySidebar";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityPage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[912px] px-4 lg:max-w-[1040px] lg:px-0">
        <div className="grid grid-cols-1 gap-0 pt-6 pb-16 lg:grid-cols-[minmax(0,1fr)_252px] lg:items-start lg:gap-8 lg:pt-8 lg:pb-20">
          {/* 정렬(?sort=)을 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
          <Suspense>
            <CommunityFeed />
          </Suspense>
          <CommunitySidebar />
        </div>
      </div>
    </div>
  );
}
