import { Suspense } from "react";
import type { Metadata } from "next";

import { DemoFlow } from "@/features/application-status/components/DemoFlow";

export const metadata: Metadata = { title: "자동 입력 흐름 시험" };

export default function DemoPage() {
  return (
    // 화면 이름(?screen=)은 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <DemoFlow />
    </Suspense>
  );
}
