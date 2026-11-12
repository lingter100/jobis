import { Suspense } from "react";
import type { Metadata } from "next";

import { JobsBoard } from "@/features/application-status/components/JobsBoard";

export const metadata: Metadata = { title: "공고 담기" };

export default function JobsPage() {
  return (
    // 검색어·분야·정렬(?q=&category=&sort=)은 브라우저에서 읽으므로 Suspense로 감싼다.
    <Suspense>
      <JobsBoard />
    </Suspense>
  );
}
