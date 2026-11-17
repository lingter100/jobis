import type { Metadata } from "next";
import { Suspense } from "react";

import { InProgressPage } from "@/features/application-status/components/InProgressPage";

export const metadata: Metadata = { title: "지원중" };

export default function Page() {
  return (
    <Suspense>
      <InProgressPage />
    </Suspense>
  );
}
