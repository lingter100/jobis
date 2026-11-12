import { ArrowUpRight, BriefcaseBusiness, Building2, FileText, Sparkles, Star } from "lucide-react";
import Link from "next/link";
import { ROUTES } from "@/constants/routes";

const links = [
  { label: "채용공고", href: ROUTES.calendar, Icon: BriefcaseBusiness },
  { label: "AI 맞춤공고", href: ROUTES.recommend, Icon: Sparkles },
  { label: "기업정보", href: ROUTES.companies, Icon: Building2 },
  { label: "스크랩", href: ROUTES.favorites, Icon: Star },
  { label: "지원관리", href: ROUTES.coverLetters, Icon: FileText },
];

export function CalendarSidePanel() {
  return (
    <aside className="hidden border-r border-[#ececea] p-3 xl:block">
      <nav aria-label="채용 메뉴" className="space-y-0.5">
        {links.map(({ label, href, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === ROUTES.calendar ? "page" : undefined}
            className="flex h-8 items-center gap-2 rounded-[5px] px-2.5 text-[13px] text-[#5c5e68] hover:bg-[#f4f4f2] aria-[current=page]:bg-[#f1f1ee] aria-[current=page]:font-semibold aria-[current=page]:text-[#1c1d22]"
          >
            <Icon aria-hidden className="size-4 shrink-0" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="my-3 border-t border-[#f0f0ee]" />
      <Link
        href={ROUTES.recommend}
        className="flex items-end justify-between gap-2 rounded-md border border-[#d8d8d4] px-3 py-2.5 text-[13px] leading-5 font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
      >
        <span>
          내 경험에 맞는
          <br />
          채용공고 추천
        </span>
        <ArrowUpRight aria-hidden className="size-4 shrink-0 text-[#8a8c95]" />
      </Link>
    </aside>
  );
}
