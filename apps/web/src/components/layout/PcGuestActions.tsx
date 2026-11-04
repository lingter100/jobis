import Link from "next/link";

import { ROUTES } from "@/constants/routes";

/** PC 헤더 오른쪽 (로그아웃 상태) */
export function PcGuestActions() {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <Link
        href={ROUTES.support()}
        className="text-xs leading-[18px] whitespace-nowrap text-[#666] hover:text-[#333]"
      >
        고객센터
      </Link>
      <Link
        href={ROUTES.auth}
        className="rounded-[4px] border border-primary/30 bg-accent px-2 py-[7px] text-xs leading-[18px] whitespace-nowrap text-primary"
      >
        회원가입/로그인
      </Link>
    </div>
  );
}
