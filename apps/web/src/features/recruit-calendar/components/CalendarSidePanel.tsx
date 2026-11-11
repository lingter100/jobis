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
    <aside className="hidden self-start rounded-3xl border border-white/80 bg-white/55 p-3 xl:block">
      <nav aria-label="채용 메뉴" className="space-y-1">
        {links.map(({ label, href, Icon }) => (
          <Link
            key={href}
            href={href}
            aria-current={href === ROUTES.calendar ? "page" : undefined}
            className="flex min-h-11 items-center gap-3 rounded-xl px-4 text-sm text-[#263b41] transition-colors hover:bg-[#e4efee] aria-[current=page]:bg-[#dbeceb] aria-[current=page]:font-semibold aria-[current=page]:text-[#174a47]"
          >
            <Icon aria-hidden className="size-5 shrink-0" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="mx-2 my-4 border-t border-[#dce7e7]" />
      <Link
        href={ROUTES.recommend}
        className="relative isolate flex min-h-28 flex-col justify-between overflow-hidden rounded-2xl bg-[#194d49] p-4 text-sm leading-5 font-semibold text-white transition-colors before:pointer-events-none before:absolute before:-right-12 before:-bottom-16 before:-z-10 before:size-44 before:rounded-full before:border-[22px] before:border-white/10 hover:bg-[#123d3a]"
      >
        <span>
          내 경험에 맞는
          <br />
          채용공고 추천
        </span>
        <ArrowUpRight
          aria-hidden
          className="size-6 self-end rounded-full bg-white/90 p-1 text-[#194d49]"
        />
      </Link>
    </aside>
  );
}
