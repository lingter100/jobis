import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { MyInquiries } from "@/features/support/components/MyInquiries";

export const metadata: Metadata = {
  title: "내 문의 내역",
};

export default function MyInquiriesPage() {
  return (
    <div className="flex w-full flex-1 flex-col bg-white">
      <PageHead title="고객센터" />
      <div className="w-full max-w-[768px] flex-1 px-5 pt-5 pb-20">
        <h2 className="mb-1 text-[15px] font-semibold text-[#1c1d22]">내 문의 내역</h2>
        <p className="mb-5 text-[13px] text-[#5c5e68]">
          답변을 확인하고 이어서 물어볼 수 있어요. 답변 후 7일 동안 추가 질문이 없으면 자동으로
          종료되고, 종료 30일 뒤 삭제돼요.
        </p>
        <MyInquiries />
      </div>
    </div>
  );
}
