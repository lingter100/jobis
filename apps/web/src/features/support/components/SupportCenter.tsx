"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { ROUTES, type SupportTab } from "@/constants/routes";
import { PageHead } from "@/components/layout/PageHead";
import { NoticeList } from "@/features/notice/components/NoticeList";
import { FaqCenter } from "@/features/support/components/FaqCenter";
import { MyInquiries } from "@/features/support/components/MyInquiries";
import { cn } from "@/lib/utils";

const TABS: { id: SupportTab; label: string }[] = [
  { id: "notice", label: "공지사항" },
  { id: "faq", label: "FAQ" },
  { id: "inquiry", label: "1:1 문의" },
];

function currentTab(value: string | null): SupportTab {
  return TABS.some((tab) => tab.id === value) ? (value as SupportTab) : "notice";
}

/** 고객센터: 공지사항·FAQ·1:1 문의(내 문의 내역)를 탭으로 오간다. 각 탭은 기존 화면을 그대로 쓴다. */
export function SupportCenter() {
  const params = useSearchParams();
  const tab = currentTab(params.get("tab"));
  // 문의 답변 알림에서 들어오면 해당 문의를 펼친다.
  const inquiryParam = Number(params.get("inquiry"));
  const openInquiryId = Number.isInteger(inquiryParam) && inquiryParam > 0 ? inquiryParam : null;

  return (
    <div className="flex w-full flex-1 flex-col bg-white">
      <PageHead title="고객센터">
        <nav aria-label="고객센터 메뉴" className="inline-flex gap-0.5">
          {TABS.map((item) => (
            <Link
              key={item.id}
              href={ROUTES.support(item.id)}
              aria-current={item.id === tab ? "page" : undefined}
              className={cn(
                "rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2]",
                item.id === tab && "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]",
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </PageHead>

      {tab === "faq" ? (
        <FaqCenter />
      ) : (
        <div className="w-full max-w-[768px] flex-1 px-5 pt-5 pb-20">
          {tab === "notice" ? (
            <NoticeList />
          ) : (
            <>
              <p className="mb-5 text-[13px] text-[#5c5e68]">
                답변을 확인하고 이어서 물어볼 수 있어요. 답변 후 7일 동안 추가 질문이 없으면
                자동으로 종료되고, 종료 30일 뒤 삭제돼요.
              </p>
              <MyInquiries key={openInquiryId ?? "list"} openInquiryId={openInquiryId} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
