import { Suspense } from "react";
import type { Metadata } from "next";

import { PaymentSuccess } from "@/features/membership/components/PaymentResult";

export const metadata: Metadata = {
  title: "결제 확인",
};

/** 결제위젯 성공 주소. 정적 export라 쿼리는 클라이언트에서 읽으며 Suspense 경계가 필요하다. */
export default function MembershipSuccessPage() {
  return (
    <Suspense fallback={<div className="flex flex-1 bg-[#fafafa]" />}>
      <PaymentSuccess />
    </Suspense>
  );
}
