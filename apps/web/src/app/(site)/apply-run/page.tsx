import { Suspense } from "react";
import type { Metadata } from "next";

import { ApplyRun } from "@/features/apply-run/ApplyRun";

export const metadata: Metadata = { title: "자동 지원" };

export default function ApplyRunPage() {
  return (
    // 공고·직무(?jobId=&positionId=)는 브라우저에서 읽으므로 Suspense로 감싼다.
    <Suspense>
      <ApplyRun />
    </Suspense>
  );
}
