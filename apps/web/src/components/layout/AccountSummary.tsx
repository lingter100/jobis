import Link from "next/link";
import { ListChecks, Star } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import type { AuthUser } from "@/features/auth/api";

/**
 * 프로필 메뉴 상단: 계정 정보 + 지원 진행상황 바로가기 (PC 드롭다운·모바일 메뉴 공용). 관리자 계정은 구직자 기능을 쓰지 않으므로
 * 바로가기를 숨긴다 (ADR-0090).
 */
export function AccountSummary({
  member,
  onNavigate,
}: {
  member: AuthUser;
  onNavigate?: () => void;
}) {
  return (
    <div>
      <p className="text-lg text-navy">{member.nickname}</p>
      <p className="text-[15px] text-[#777]">{member.email}</p>
      {member.role !== "ADMIN" && (
        <>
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
          <Link
            href={ROUTES.favorites}
            onClick={onNavigate}
            className="mt-3 flex gap-3 rounded-xl border border-[#eee] bg-white px-4 py-3"
          >
            <Star aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
            <span>
              <span className="block text-base text-[#333]">즐겨찾기한 공고</span>
              <span className="block text-sm text-[#777]">저장한 공고를 모아 보세요</span>
            </span>
          </Link>
        </>
      )}
    </div>
  );
}
