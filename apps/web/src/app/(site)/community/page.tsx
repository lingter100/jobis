import { Suspense } from "react";
import type { Metadata } from "next";

import { CommunityFeed } from "@/features/community/components/CommunityFeed";
import { CommunitySidebar } from "@/features/community/components/CommunitySidebar";
import { PopularPostsProvider } from "@/features/community/components/PopularPosts";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityPage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[1440px] px-4 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 gap-0 pt-6 pb-16 lg:grid-cols-[minmax(0,1fr)_minmax(260px,30%)] lg:items-start lg:gap-8 lg:pt-12 lg:pb-20">
          {/* 정렬(?sort=)을 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
          {/* 인기글은 한 번만 불러와 모바일(피드 위)과 PC 사이드바가 함께 쓴다. */}
          <PopularPostsProvider>
            <Suspense>
              <CommunityFeed />
            </Suspense>
            <CommunitySidebar />
          </PopularPostsProvider>
        </div>
      </div>
    </div>
  );
}
