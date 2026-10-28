import { Suspense } from "react";
import type { Metadata } from "next";

import { PostDetailView } from "@/features/community/components/PostDetailView";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityPostViewPage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[768px] px-4 pt-8 pb-16 lg:px-0 lg:pb-20">
        {/* 글 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <PostDetailView />
        </Suspense>
      </div>
    </div>
  );
}
