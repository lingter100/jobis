import type { Metadata } from "next";

import { NoticeList } from "@/features/notice/components/NoticeList";

export const metadata: Metadata = {
  title: "공지사항",
};

export default function NoticesPage() {
  return (
    <div className="mx-auto w-full max-w-[768px] flex-1 px-4 pt-10 pb-20 lg:px-0">
      <h1 className="mb-6 text-2xl font-bold text-navy">공지사항</h1>
      <NoticeList />
    </div>
  );
}
