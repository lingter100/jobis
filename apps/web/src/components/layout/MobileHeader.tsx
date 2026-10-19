import Image from "next/image";
import Link from "next/link";

import { MobileMenuSheet } from "@/components/layout/MobileMenuSheet";
import { MOBILE_HEADER_LINKS } from "@/constants/navigation";
import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";

type MobileHeaderProps = {
  className?: string;
};

export function MobileHeader({ className }: MobileHeaderProps) {
  return (
    <header
      className={cn(
        "sticky top-0 z-40 flex h-[52px] items-center border-b border-[#ddd] bg-white px-2",
        className,
      )}
    >
      <Link href={ROUTES.home} aria-label="잡이스 홈" className="shrink-0">
        <Image src="/brand/jobis-icon.png" alt="Jobis" width={32} height={32} priority />
      </Link>

      <nav aria-label="바로가기" className="ml-3 flex items-center gap-3">
        {MOBILE_HEADER_LINKS.map((link) => (
          <Link
            key={link.label}
            href={link.href}
            className="text-sm leading-[19px] font-semibold text-[#999]"
          >
            {link.label}
          </Link>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <Link
          href={ROUTES.comingSoon}
          className="rounded-[4px] border border-primary/30 bg-accent px-2 py-[7px] text-xs leading-[18px] text-primary"
        >
          앱 다운로드
        </Link>
        <MobileMenuSheet />
      </div>
    </header>
  );
}
