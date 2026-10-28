import { Suspense } from "react";
import type { Metadata } from "next";

import { CommunityFeed } from "@/features/community/components/CommunityFeed";
import { CommunitySidebar } from "@/features/community/components/CommunitySidebar";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityPage() {
  return (
    <div className="relative isolate flex-1">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[320px] bg-gradient-to-b from-accent to-white"
      />
      <div className="mx-auto w-full max-w-[912px] px-4 lg:max-w-[1040px] lg:px-0">
        <div className="grid grid-cols-1 gap-0 pt-10 pb-16 lg:grid-cols-[768px_252px] lg:items-start lg:gap-5 lg:pb-20">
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
