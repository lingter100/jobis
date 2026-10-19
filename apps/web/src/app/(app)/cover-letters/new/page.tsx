import { Suspense } from "react";
import type { Metadata } from "next";

import { CoverLetterEditor } from "@/features/cover-letter/components/CoverLetterEditor";

export const metadata: Metadata = {
  title: "자기소개서 작성",
};

export default function CoverLetterNewPage() {
  return (
    // 공고 정보(?jobId=&positionId=)는 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <CoverLetterEditor />
    </Suspense>
  );
}
