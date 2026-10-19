import Link from "next/link";
import {
  Building2,
  CalendarDays,
  FileText,
  FolderOpen,
  MessageSquareText,
  Newspaper,
  Smile,
  Trophy,
  type LucideIcon,
} from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { cn } from "@/lib/utils";

type QuickMenuItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  /** 모바일에서도 보이는 항목 */
  mobile?: boolean;
};

const QUICK_MENU_ITEMS: QuickMenuItem[] = [
  { label: "채용달력", href: ROUTES.comingSoon, icon: CalendarDays, mobile: true },
  { label: "채용공고", href: ROUTES.jobs, icon: Newspaper, mobile: true },
  { label: "채용큐레이션", href: ROUTES.comingSoon, icon: FolderOpen },
  { label: "대외활동·공모전", href: ROUTES.comingSoon, icon: Trophy, badge: "N" },
  { label: "기업정보", href: ROUTES.comingSoon, icon: Building2, mobile: true },
  { label: "채팅", href: ROUTES.comingSoon, icon: MessageSquareText },
  { label: "자기소개서", href: ROUTES.coverLetterNew, icon: FileText },
  { label: "커뮤니티", href: ROUTES.comingSoon, icon: Smile, mobile: true },
];

/** 아이콘 바로가기. PC는 8개, 모바일은 4개를 보여준다. */
export function QuickMenu() {
  return (
    <nav aria-label="바로가기 메뉴">
      <ul className="grid grid-cols-4 gap-y-4 md:flex md:justify-center md:gap-0">
        {QUICK_MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.label} className={cn("md:w-[128px]", !item.mobile && "hidden md:block")}>
              <Link href={item.href} className="flex flex-col items-center gap-2">
                <span className="relative flex size-[60px] items-center justify-center rounded-2xl bg-ivory md:size-12 md:rounded-xl">
                  <Icon aria-hidden className="size-7 text-primary md:size-6" />
                  {item.badge && (
                    <span className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="text-sm text-[#333] md:text-[13px]">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
