import type { Metadata } from "next";

import { MyInquiries } from "@/features/support/components/MyInquiries";

export const metadata: Metadata = {
  title: "내 문의 내역",
};

export default function MyInquiriesPage() {
  return (
    <div className="mx-auto w-full max-w-[768px] flex-1 px-4 pt-10 pb-20 lg:px-0">
      <h1 className="mb-2 text-2xl font-bold text-navy">내 문의 내역</h1>
      <p className="mb-6 text-sm text-[#777]">
        답변을 확인하고 이어서 물어볼 수 있어요. 답변 후 7일 동안 추가 질문이 없으면 자동으로
        종료되고, 종료 30일 뒤 삭제돼요.
      </p>
      <MyInquiries />
    </div>
  );
}
