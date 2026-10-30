import type { Metadata } from "next";
import Link from "next/link";

import { ADMIN_MENU } from "@/features/admin/constants";

export const metadata: Metadata = {
  title: "관리자",
};

/** SC-25 관리자 홈. 대시보드 수치는 후속 범위라 메뉴 바로가기만 둔다. */
export default function AdminHomePage() {
  return (
    <section className="px-6 py-8">
      <p className="text-xs font-medium text-muted-foreground">SC-25</p>
      <h1 className="mt-1 text-2xl font-bold text-navy">관리자 홈</h1>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ADMIN_MENU.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="block rounded border border-[#e5e5e5] bg-white px-5 py-4 hover:border-primary"
            >
              <span className="font-semibold text-navy">{item.label}</span>
              <span className="mt-1 block text-sm text-muted-foreground">{item.description}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
