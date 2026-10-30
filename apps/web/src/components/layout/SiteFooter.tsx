import Link from "next/link";

import { Container } from "@/components/common/Container";
import { InquiryDialog } from "@/features/support/components/InquiryDialog";
import { type NavLink, FOOTER_LINKS } from "@/constants/navigation";

/** PC·모바일에서 공통으로 구현된 고객지원 링크만 표시한다. */
export function SiteFooter() {
  return (
    <footer className="border-t border-border bg-ivory">
      <Container className="py-7 md:py-9">
        <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
          {FOOTER_LINKS.map((link) => (
            <li key={link.label}>
              <FooterLink link={link} className="text-sm text-[#555] hover:text-navy" />
            </li>
          ))}
        </ul>
      </Container>
    </footer>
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
