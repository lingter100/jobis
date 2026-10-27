import { Suspense } from "react";
import type { Metadata } from "next";

import { NoticeDetailView } from "@/features/notice/components/NoticeDetailView";

export const metadata: Metadata = {
  title: "공지사항",
};

export default function NoticeViewPage() {
  return (
    <div className="mx-auto w-full max-w-[768px] flex-1 px-4 pt-8 pb-20 lg:px-0">
      {/* 공지 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
      <Suspense>
        <NoticeDetailView />
      </Suspense>
    </div>
  );
}
