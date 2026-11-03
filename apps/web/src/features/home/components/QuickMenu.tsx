import Link from "next/link";
import {
  Building2,
  CalendarDays,
  FileText,
  BookOpen,
  Newspaper,
  Smile,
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
  { label: "채용달력", href: ROUTES.calendar, icon: CalendarDays, mobile: true },
  { label: "채용공고 목록", href: ROUTES.jobs, icon: Newspaper, mobile: true },
  { label: "기업정보", href: ROUTES.companies, icon: Building2, mobile: true },
  { label: "내 경험", href: ROUTES.experiences, icon: BookOpen, mobile: true },
  { label: "자기소개서", href: ROUTES.coverLetters, icon: FileText, mobile: true },
  { label: "커뮤니티", href: ROUTES.community, icon: Smile, mobile: true },
];

/** 아이콘 바로가기. PC·모바일에서 구현된 여섯 화면을 보여준다. */
export function QuickMenu() {
  return (
    <nav aria-label="바로가기 메뉴">
      <ul className="grid grid-cols-3 gap-y-3 md:flex md:justify-center md:gap-0">
        {QUICK_MENU_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.label} className={cn("md:w-[128px]", !item.mobile && "hidden md:block")}>
              <Link
                href={item.href}
                className="group flex flex-col items-center gap-2 rounded-xl px-1 py-2 focus-visible:outline-2 focus-visible:outline-primary"
              >
                <span className="relative flex size-10 items-center justify-center rounded-xl border border-[#edf1f5] bg-[#f5f8fb] group-hover:border-primary/30 group-hover:bg-accent md:size-12">
                  <Icon aria-hidden className="size-5 text-primary md:size-6" />
                  {item.badge && (
                    <span className="absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-white">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="text-[13px] font-medium text-[#475467] group-hover:text-primary">
                  {item.label}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
