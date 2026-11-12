import { Suspense } from "react";
import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { CommunityFeed } from "@/features/community/components/CommunityFeed";
import { CommunitySidebar } from "@/features/community/components/CommunitySidebar";
import { PopularPostsProvider } from "@/features/community/components/PopularPosts";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityPage() {
  return (
    <div className="flex-1 bg-white">
      <PageHead title="커뮤니티" />
      <div className="w-full px-5">
        <div className="grid grid-cols-1 gap-0 pt-5 pb-16 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-8">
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
