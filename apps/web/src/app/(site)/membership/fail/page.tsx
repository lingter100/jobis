import { Suspense } from "react";
import type { Metadata } from "next";

import { PaymentFail } from "@/features/membership/components/PaymentResult";

export const metadata: Metadata = {
  title: "결제 실패",
};

/** 결제위젯 실패 주소. 정적 export라 쿼리는 클라이언트에서 읽으며 Suspense 경계가 필요하다. */
export default function MembershipFailPage() {
  return (
    <Suspense fallback={<div className="flex flex-1 bg-[#fafafa]" />}>
      <PaymentFail />
    </Suspense>
  );
}
