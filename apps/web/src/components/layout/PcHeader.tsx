import Image from "next/image";
import Link from "next/link";

import { PcAuthActions } from "@/components/layout/PcAuthActions";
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

      <PcAuthActions />
    </header>
  );
}
