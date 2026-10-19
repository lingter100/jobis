import Link from "next/link";

import { ROUTES } from "@/constants/routes";

/**
 * PC 헤더 오른쪽 (로그아웃 상태). 와이어프레임에서는 로그인 상태로 고정하므로 쓰지 않고,
 * 로그인 기능을 연동할 때 PcAccountActions와 전환한다.
 */
export function PcGuestActions() {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Link
        href={ROUTES.comingSoon}
        className="rounded-[4px] border border-primary/30 bg-accent px-2 py-[7px] text-xs leading-[18px] whitespace-nowrap text-primary"
      >
        회원가입/로그인
      </Link>
      <Link
        href={ROUTES.comingSoon}
        className="rounded-[4px] border border-[#eee] bg-white px-2 pt-[5px] pb-[6px] text-xs leading-[18px] whitespace-nowrap text-[#555]"
      >
        기업서비스
      </Link>
    </div>
  );
}
