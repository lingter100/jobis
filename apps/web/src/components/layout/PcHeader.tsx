import Image from "next/image";
import Link from "next/link";

import { PcAccountActions } from "@/components/layout/PcAccountActions";
import { PcNavList } from "@/components/layout/PcNavList";
import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";

type PcHeaderProps = {
  className?: string;
};

export function PcHeader({ className }: PcHeaderProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-40 h-[52px] items-center justify-between border-b border-[#ddd] bg-white px-4 lg:px-[30px]",
        className,
      )}
    >
      <div className="flex h-full items-center gap-6 lg:gap-10">
        <Link href={ROUTES.home} aria-label="잡이스 홈" className="shrink-0">
          <Image src="/brand/jobis-logo.png" alt="Jobis" width={109} height={33} priority />
        </Link>
        <PcNavList />
      </div>

      {/* 로그인 기능 연동 전까지 로그인 상태로 고정 (로그아웃 상태: PcGuestActions) */}
      <PcAccountActions />
    </header>
  );
}
