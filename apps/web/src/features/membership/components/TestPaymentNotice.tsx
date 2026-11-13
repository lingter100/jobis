import { Info } from "lucide-react";

import { TEST_PAYMENT_NOTICE } from "@/features/membership/api";
import { cn } from "@/lib/utils";

/** 결제 화면·결과·내역에 항상 붙이는 테스트 결제 안내 (ADR-0149). */
export function TestPaymentNotice({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]",
        className,
      )}
    >
      <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong className="font-semibold text-[#1c1d22]">{TEST_PAYMENT_NOTICE}</strong> 토스페이먼츠
        테스트 환경에서 결제 흐름만 확인합니다.
      </span>
    </p>
  );
}
