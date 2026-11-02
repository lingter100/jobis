import Link from "next/link";
import { PostingSectionNav } from "./PostingSectionNav";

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

/**
 * 공고 상세. PC: 왼쪽 달력(110) | 본문(760) | 오른쪽(160), 모바일: 본문만 한 열로 보여준다.
 */
export function JobPostingDetail({ posting }: { posting: JobPosting }) {
  return (
    <>
      <Container size="content">
        <JobPostingSummary posting={posting} />
      </Container>

      <PostingSectionNav />

      <div className="bg-ivory/60 py-4 md:py-6">
        <Container size="content" className="flex items-start gap-3">
          <aside className="sticky top-[110px] hidden w-[110px] shrink-0 flex-col gap-2 lg:flex">
            {!posting.isRolling && (
              <MiniCalendar date={posting.endAt} highlight={[posting.startAt, posting.endAt]} />
            )}
            <Link
              href={ROUTES.calendar}
              className="flex h-9 items-center justify-center rounded-md bg-primary text-xs font-semibold text-white"
            >
              채용달력에서 보기
            </Link>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col gap-4">
            <section
              id="description"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <JobDescriptionContent posting={posting} />
            </section>

            <section
              id="cover-letter"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <h2 className="mb-4 text-lg font-bold text-[#333]">모집 직무·자기소개서 문항</h2>
              <JobPositionList posting={posting} />
            </section>

            <section
              id="company"
              className="scroll-mt-[110px] rounded-lg bg-white p-4 md:px-8 md:py-6"
            >
              <CompanyInfoContent posting={posting} />
            </section>
          </div>
        </Container>
      </div>
    </>
  );
}
