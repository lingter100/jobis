import Link from "next/link";

import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import {
  CompanyInfoContent,
  JobDescriptionContent,
} from "@/features/job-posting/components/JobPostingInfo";
import { JobPositionList } from "@/features/job-posting/components/JobPositionList";
import { JobPostingSummary } from "@/features/job-posting/components/JobPostingSummary";
import { MiniCalendar } from "@/features/job-posting/components/MiniCalendar";
import type { JobPosting } from "@/features/job-posting/types";

const DETAIL_TABS = [
  { id: "cover-letter", label: "자기소개서" },
  { id: "description", label: "상세 요강" },
  { id: "company", label: "기업 정보" },
];

/**
 * 공고 상세. PC: 왼쪽 달력(110) | 본문(760) | 오른쪽(160), 모바일: 본문만 한 열로 보여준다.
 */
export function JobPostingDetail({ posting }: { posting: JobPosting }) {
  return (
    <>
      <Container size="content">
        <JobPostingSummary posting={posting} />
      </Container>

      {/* 헤더(52px) 아래에 붙는 탭 */}
      <nav
        aria-label="공고 상세 메뉴"
        className="sticky top-[52px] z-30 border-b border-[#ddd] bg-white"
      >
        <Container size="content">
          <ul className="grid grid-cols-3">
            {DETAIL_TABS.map((tab, index) => (
              <li key={tab.id}>
                <a
                  href={`#${tab.id}`}
                  className={
                    index === 0
                      ? "block border-b-2 border-primary py-3 text-center text-[15px] font-semibold text-[#333]"
                      : "block py-3 text-center text-[15px] text-[#555]"
                  }
                >
                  {tab.label}
                </a>
              </li>
            ))}
          </ul>
        </Container>
      </nav>

      <div className="bg-ivory/60 py-4 md:py-6">
        <Container size="content" className="flex items-start gap-3">
          <aside className="sticky top-[110px] hidden w-[110px] shrink-0 flex-col gap-2 lg:flex">
            <MiniCalendar date={posting.endAt} highlight={[posting.startAt, posting.endAt]} />
            <Link
              href={ROUTES.calendar}
              className="flex h-9 items-center justify-center rounded-md bg-primary text-xs font-semibold text-white"
            >
              채용달력에서 보기
            </Link>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <section
              id="cover-letter"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <JobPositionList posting={posting} />
            </section>

            <section
              id="description"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <JobDescriptionContent posting={posting} />
            </section>

            <section
              id="company"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <CompanyInfoContent posting={posting} />
            </section>
          </div>

          <aside className="hidden w-[160px] shrink-0 lg:block">
            <Link
              href={ROUTES.comingSoon}
              className="flex h-10 items-center justify-center rounded-md border border-[#ddd] bg-white text-sm text-[#555]"
            >
              기업 회원 공고 신청
            </Link>
          </aside>
        </Container>
      </div>
    </>
  );
}
