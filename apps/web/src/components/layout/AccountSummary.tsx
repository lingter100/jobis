import Link from "next/link";
import { ListChecks } from "lucide-react";

import { MOCK_SIGNED_IN_USER } from "@/components/layout/account";
import { ROUTES } from "@/constants/routes";

/** 프로필 메뉴 상단: 계정 정보 + 지원 진행상황 바로가기 (PC 드롭다운·모바일 메뉴 공용) */
export function AccountSummary({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div>
      <p className="text-lg text-navy">{MOCK_SIGNED_IN_USER.email}</p>
      <p className="text-[15px] text-[#777]">{MOCK_SIGNED_IN_USER.signUpMethod}</p>

      <Link
        href={ROUTES.coverLetters}
        onClick={onNavigate}
        className="mt-4 flex gap-3 rounded-xl border border-[#eee] bg-white px-4 py-3"
      >
        <ListChecks aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
        <span>
          <span className="block text-base text-[#333]">지원 진행상황</span>
          <span className="block text-sm text-[#777]">지원 진행상황을 확인하세요</span>
        </span>
      </Link>
    </div>
  );
}
