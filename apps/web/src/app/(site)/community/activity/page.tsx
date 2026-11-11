import { Suspense } from "react";
import type { Metadata } from "next";

import { ActivityView } from "@/features/community/components/ActivityView";

export const metadata: Metadata = {
  title: "내 활동",
};

export default function CommunityActivityPage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[768px] px-4 pt-8 pb-16 lg:px-0 lg:pb-20">
        {/* 탭(?tab=)은 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <ActivityView />
        </Suspense>
      </div>
    </div>
  );
}
