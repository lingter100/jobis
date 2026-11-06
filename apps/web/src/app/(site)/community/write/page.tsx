import { Suspense } from "react";
import type { Metadata } from "next";

import { CommunityWriteForm } from "@/features/community/components/CommunityWriteForm";

export const metadata: Metadata = {
  title: "커뮤니티 글쓰기",
};

export default function CommunityWritePage() {
  return (
    <div className="flex-1 bg-white">
      <div className="mx-auto w-full max-w-[768px] px-4 pt-10 pb-16 lg:px-0 lg:pb-20">
        {/* 미리 채울 주제(?topic=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <CommunityWriteForm />
        </Suspense>
      </div>
    </div>
  );
}
