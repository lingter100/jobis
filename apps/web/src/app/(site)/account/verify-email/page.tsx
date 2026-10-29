import { Suspense } from "react";
import type { Metadata } from "next";

import { EmailVerificationConfirm } from "@/features/account/components/EmailVerificationConfirm";

export const metadata: Metadata = {
  title: "이메일 인증",
};

export default function EmailVerificationPage() {
  return (
    <Suspense fallback={<div className="flex flex-1 bg-[#fafafa]" />}>
      <EmailVerificationConfirm />
    </Suspense>
  );
}
