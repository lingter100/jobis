"use client";

import Link from "next/link";

import { adminMenuFor } from "@/features/admin/constants";
import { useAuth } from "@/features/auth/components/AuthProvider";

/** 관리자 홈 메뉴 바로가기. 운영자에게는 최고 관리자 전용 메뉴를 숨긴다 (ADR-0090). */
export function AdminHomeMenu() {
  const { user } = useAuth();
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {adminMenuFor(user?.adminLevel).map((item) => (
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
  );
}
