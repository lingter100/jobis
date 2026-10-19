import Link from "next/link";

import { ROUTES } from "@/constants/routes";

/** 띠 배너 광고 자리 */
export function AdStrip() {
  return (
    <Link
      href={ROUTES.comingSoon}
      className="mx-auto flex h-20 max-w-[600px] items-center justify-between rounded-lg bg-navy px-8"
    >
      <span className="text-[15px] font-semibold text-white">
        무료 컨설팅 신청 시, 현직자 특강 다시보기 제공
      </span>
      <span aria-hidden className="h-12 w-24 rounded bg-white/15" />
    </Link>
  );
}
