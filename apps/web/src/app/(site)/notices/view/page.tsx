import { Suspense } from "react";
import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { NoticeDetailView } from "@/features/notice/components/NoticeDetailView";

export const metadata: Metadata = {
  title: "공지사항",
};

export default function NoticeViewPage() {
  return (
    <div className="flex w-full flex-1 flex-col bg-white">
      <PageHead title="고객센터" />
      <div className="w-full max-w-[768px] flex-1 px-5 pt-5 pb-20">
        {/* 공지 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다. */}
        <Suspense>
          <NoticeDetailView />
        </Suspense>
      </div>
    </div>
  );
}
