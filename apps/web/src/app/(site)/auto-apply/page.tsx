import { Suspense } from "react";
import type { Metadata } from "next";

import { Container } from "@/components/common/Container";
import { AutoApplyFlow } from "@/features/auto-apply/components/AutoApplyFlow";

export const metadata: Metadata = {
  title: "지원서 자동 입력",
};

export default function AutoApplyPage() {
  return (
    <div className="flex-1 bg-ivory/60 py-8 md:py-12">
      <Container size="content">
        {/* 공고 상세에서 넘어온 공고(?jobId=)는 브라우저에서 읽으므로 Suspense로 감싼다. */}
        <Suspense>
          <AutoApplyFlow />
        </Suspense>
      </Container>
    </div>
  );
}
