import Link from "next/link";

import { Container } from "@/components/common/Container";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import {
  type NavLink,
  FOOTER_LINK_GROUPS,
  FOOTER_POLICY_LINKS,
  MOBILE_FOOTER_ACTIONS,
  MOBILE_FOOTER_LINKS,
} from "@/constants/navigation";

/** 참고 사이트와 같이 PC와 모바일의 푸터 구성을 다르게 둔다. */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-ivory">
      <PcFooter />
      <MobileFooter />
    </footer>
  );
}

/** 회사명 → 서비스·기업서비스 링크 → 정책 링크 */
function PcFooter() {
  return (
    <Container className="hidden pt-10 pb-[70px] md:block">
      <p className="text-base leading-[25px] font-medium text-[#333]">잡이스</p>

      <div className="mt-5 flex flex-col gap-4">
        {FOOTER_LINK_GROUPS.map((group) => (
          <div key={group.title} className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="min-w-[74px] text-base text-[#333]">{group.title}</span>
            {group.links.map((link) => (
              <Link key={link.label} href={link.href} className="text-base text-[#555]">
                {link.label}
              </Link>
            ))}
          </div>
        ))}
      </div>

      <ul className="mt-[75px] flex flex-wrap items-center gap-x-5 gap-y-2">
        {FOOTER_POLICY_LINKS.map((link) => (
          <li key={link.label}>
            <FooterLink link={link} className="text-base text-[#555]" />
          </li>
        ))}
      </ul>
    </Container>
  );
}

/** 채널 링크 → 문의·제휴 버튼 → 정책 링크·회사명 */
function MobileFooter() {
  return (
    <div className="px-4 pt-8 pb-12 md:hidden">
      <ul className="flex flex-wrap gap-x-4 gap-y-2">
        {MOBILE_FOOTER_LINKS.map((link) => (
          <li key={link.label}>
            <Link href={link.href} className="text-[13px] text-[#555]">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-6 flex gap-2">
        {MOBILE_FOOTER_ACTIONS.map((link) => (
          <FooterLink
            key={link.label}
            link={link}
            className="flex h-9 flex-1 items-center justify-center rounded-md border border-[#ddd] bg-white text-[13px] text-[#555]"
          />
        ))}
      </div>

      <ul className="mt-6 flex flex-wrap gap-x-3 gap-y-1">
        {FOOTER_POLICY_LINKS.map((link) => (
          <li key={link.label}>
            <FooterLink link={link} className="text-xs text-[#999]" />
          </li>
        ))}
      </ul>
      <p className="mt-4 text-xs text-[#999]">잡이스</p>
    </div>
  );
}

/** 일반 링크, 또는 문의처럼 창을 여는 항목 */
function FooterLink({ link, className }: { link: NavLink; className: string }) {
  if (link.action === "inquiry") {
    return (
      <InquiryDialog
        trigger={
          <button type="button" className={className}>
            {link.label}
          </button>
        }
      />
    );
  }
  return (
    <Link href={link.href} className={className}>
      {link.label}
    </Link>
  );
}
