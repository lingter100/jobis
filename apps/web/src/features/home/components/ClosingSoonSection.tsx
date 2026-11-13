import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { ReloadButton, SectionHeader } from "@/features/home/components/SectionHeader";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { formatDday } from "@/lib/date";

/**
 * 곧 마감하는 인기 공고. PC는 6열 카드, 모바일은 2열 카드 + 하단 새로 불러오기.
 */
export function ClosingSoonSection() {
  return (
    <section aria-label="곧 마감하는 인기 공고">
      <SectionHeader
        className="hidden md:flex"
        title="곧 마감하는 인기 공고 TOP 24"
        aside={<ReloadButton />}
      />
      <div className="md:hidden">
        <h2 className="text-[15px] leading-[25px] font-semibold text-[#1c1d22]">
          곧 마감하는 인기공고
        </h2>
        <p className="mt-1 text-sm text-[#8a8c95]">대기업·공기업 채용정보를 확인해 보세요</p>
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-2 md:mt-6 md:grid-cols-3 md:gap-6 lg:grid-cols-6">
        {MOCK_JOB_POSTINGS.map((posting) => (
          <li key={posting.id}>
            <Link
              href={ROUTES.jobView(posting.id)}
              className="flex h-[124px] flex-col items-center justify-center gap-1 rounded-md border border-[#e2e2de] bg-white md:h-[131px] md:border-0"
            >
              <span className="rounded-full bg-[#eaf5f1] px-3 py-1 text-sm font-semibold text-navy">
                {formatDday(posting.endAt)}
              </span>
              <span className="mt-2 max-w-[90%] truncate text-[15px] font-semibold text-[#1c1d22]">
                {posting.companyName}
              </span>
              <span className="text-xs text-[#8a8c95]">
                {posting.writerCount.toLocaleString()}명 작성
              </span>
            </Link>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex justify-center md:hidden">
        <ReloadButton />
      </div>
    </section>
  );
}
