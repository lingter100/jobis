import { Suspense } from "react";
import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { MemberPostsView } from "@/features/community/components/MemberPostsView";

export const metadata: Metadata = {
  title: "커뮤니티",
};

export default function CommunityMemberPage() {
  return (
    <div className="flex-1 bg-white">
      <PageHead title="커뮤니티" />
      <div className="w-full max-w-[768px] px-5 pt-5 pb-16">
        {/* 사용자 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <MemberPostsView />
        </Suspense>
      </div>
    </div>
  );
}
