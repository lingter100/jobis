import Link from "next/link";
import { ChevronLeft, ChevronRight, UserRound } from "lucide-react";

import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import { MOCK_ACTIVE_CHATS } from "@/features/intern/mocks/active-chats";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { findMockJobPosting } from "@/features/job-posting/mocks/job-postings";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

/** 말풍선 배경은 카드 순서대로 돌아가며 쓴다. */
const BUBBLE_COLORS = [
  "border-[#cfe6ef] bg-accent",
  "border-[#e3e0f2] bg-[#f3f1fa]",
  "border-[#f1e8c8] bg-[#fbf7e6]",
];

/** 인턴 채용공고 상단: 실시간 대화가 활발한 공고 */
export function ActiveChatPostings() {
  const items = MOCK_ACTIVE_CHATS.flatMap((chat) => {
    const posting = findMockJobPosting(chat.jobPostingId);
    return posting ? [{ chat, posting }] : [];
  });

  return (
    <section
      aria-labelledby="active-chat-heading"
      className="bg-mint/20 pt-8 pb-16 md:pt-16 md:pb-[76px]"
    >
      <Container size="content">
        <div className="flex items-center justify-between">
          <h2 id="active-chat-heading" className="mb-4 text-base font-semibold text-[#333]">
            실시간 대화가 활발한 공고 💬
          </h2>
          <span className="mb-3 hidden items-center gap-1 px-2 text-xs md:flex">
            <ChevronLeft aria-hidden className="size-4 text-[#999]" />
            <span className="text-[#333]">1</span>
            <span className="text-[#777]">/ 1</span>
            <ChevronRight aria-hidden className="size-4 text-[#999]" />
          </span>
        </div>

        <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0">
          {items.map(({ chat, posting }, index) => (
            <li key={posting.id} className="w-[300px] shrink-0 snap-start md:w-auto">
              <Link
                href={ROUTES.jobDetail(posting.id)}
                className="flex h-full flex-col rounded-lg border border-[#eee] bg-white px-4 pt-4 pb-5 hover:shadow-md"
              >
                <div className="mb-3 flex h-16 items-center">
                  <CompanyLogo companyName={posting.companyName} className="mr-3 size-16 text-xl" />
                  <div className="min-w-0">
                    <p className="mb-1 truncate text-[15px] font-semibold text-[#333]">
                      {posting.title}
                    </p>
                    <p className="text-[13px] text-[#333]">{posting.companyName}</p>
                    <p className="text-[13px]">
                      <span className="mr-1 text-[#333]">마감일</span>
                      <span className="text-[#777]">~{formatDateTime(posting.endAt)}</span>
                    </p>
                  </div>
                </div>
                <div
                  className={cn(
                    "h-[90px] rounded-t-[20px] rounded-br-[20px] border px-4 py-3 shadow-sm",
                    BUBBLE_COLORS[index % BUBBLE_COLORS.length],
                  )}
                >
                  <p className="line-clamp-2 h-[42px] text-sm text-[#555]">{chat.message}</p>
                  <p className="flex items-center text-[13px] whitespace-nowrap text-[#777]">
                    <UserRound aria-hidden className="mr-1 size-3.5" />
                    <span className="max-w-[80px] truncate md:max-w-[97px]">{chat.nickname}</span>
                    <span aria-hidden className="mx-2 h-2.5 w-px bg-[#ccc]" />
                    <span className="mr-1">방금 {chat.participantCount}명 참여</span>
                    <span className="flex h-5 w-[41px] items-center justify-center rounded bg-[#fdecec] text-[11px] text-[#e5484d]">
                      Hot ↑
                    </span>
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </section>
  );
}
