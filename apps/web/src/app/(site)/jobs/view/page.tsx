import { Suspense } from "react";
import type { Metadata } from "next";

import { JobPostingView } from "@/features/job-posting/components/JobPostingView";

export const metadata: Metadata = {
  title: "채용공고",
};

export default function JobPostingViewPage() {
  return (
    // 공고 id(?id=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <JobPostingView />
    </Suspense>
  );
}
