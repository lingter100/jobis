import { Suspense } from "react";
import type { Metadata } from "next";

import { SupportCenter } from "@/features/support/components/SupportCenter";

export const metadata: Metadata = {
  title: "고객센터",
};

export default function SupportPage() {
  return (
    // 탭(?tab=)은 브라우저에서 읽으므로 정적 빌드 시 Suspense로 감싼다.
    <Suspense>
      <SupportCenter />
    </Suspense>
  );
}
