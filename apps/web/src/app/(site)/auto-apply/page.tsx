import { Suspense } from "react";
import type { Metadata } from "next";

import { AutoApplyFlow } from "@/features/auto-apply/components/AutoApplyFlow";

export const metadata: Metadata = {
  title: "지원서 자동 입력",
};

export default function AutoApplyPage() {
  return (
    // 공고 상세에서 넘어온 공고(?jobId=)는 브라우저에서 읽으므로 Suspense로 감싼다.
    <Suspense>
      <AutoApplyFlow />
    </Suspense>
  );
}
