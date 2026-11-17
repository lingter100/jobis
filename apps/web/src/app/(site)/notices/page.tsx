import type { Metadata } from "next";

import { SupportRedirect } from "@/features/support/components/SupportRedirect";

export const metadata: Metadata = {
  title: "공지사항",
};

/** 이 주소의 화면은 고객센터(/support)로 합쳤다. 옛 링크가 끊기지 않도록 주소만 남긴다. */
export default function NoticesPage() {
  return <SupportRedirect tab="notice" />;
}
