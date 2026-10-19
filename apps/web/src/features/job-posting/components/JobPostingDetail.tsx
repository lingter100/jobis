import Link from "next/link";

import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { JobPositionList } from "@/features/job-posting/components/JobPositionList";
import { JobPostingSummary } from "@/features/job-posting/components/JobPostingSummary";
import { MiniCalendar } from "@/features/job-posting/components/MiniCalendar";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime } from "@/lib/date";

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
              href={ROUTES.comingSoon}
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
              aria-labelledby="description-heading"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <h2 id="description-heading" className="text-lg font-bold text-[#333]">
                상세 요강
              </h2>
              <dl className="mt-4 grid grid-cols-[80px_1fr] gap-y-2 text-sm">
                <dt className="text-[#999]">접수기간</dt>
                <dd className="text-[#333]">
                  {formatDateTime(posting.startAt)} ~ {formatDateTime(posting.endAt)}
                </dd>
                <dt className="text-[#999]">모집직무</dt>
                <dd className="text-[#333]">
                  {posting.positions.map((position) => position.name).join(", ")}
                </dd>
                <dt className="text-[#999]">채용형태</dt>
                <dd className="text-[#333]">{posting.employmentTypes.join(", ")}</dd>
              </dl>
              {/* 공고 원문(이미지·본문) 자리 */}
              <div
                aria-hidden
                className="mt-6 flex h-[320px] items-center justify-center rounded-md bg-ivory text-sm text-[#999]"
              >
                공고 원문
              </div>
            </section>

            <section
              id="company"
              aria-labelledby="company-heading"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <h2 id="company-heading" className="text-lg font-bold text-[#333]">
                기업 정보
              </h2>
              <div className="mt-4 flex items-center gap-3 rounded-md border border-[#eee] p-4">
                <CompanyLogo companyName={posting.companyName} className="size-12 text-xl" />
                <div>
                  <p className="font-semibold text-[#333]">{posting.companyName}</p>
                  <p className="text-sm text-[#999]">{posting.companyType}</p>
                </div>
              </div>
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
