import Link from "next/link";
import { Gift } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { formatDateTime } from "@/lib/date";

/** 모바일 홈 상단 이벤트 배너 */
export function MobileEventBanner() {
  return (
    <section
      aria-label="가입 이벤트"
      className="relative overflow-hidden rounded-xl bg-accent px-6 pt-10 pb-6"
    >
      <p className="flex items-center gap-1 text-sm font-semibold text-primary">
        <Gift aria-hidden className="size-4" />
        가입 이벤트
      </p>
      <p className="mt-2 text-lg leading-[25px] font-bold text-[#1e1e1e]">
        취업시즌 합격자료가
        <br />
        준비되었어요
      </p>
      <Link
        href={ROUTES.comingSoon}
        className="mt-8 flex h-12 items-center justify-center rounded-md bg-primary text-[15px] font-semibold text-white"
      >
        가입하고 합격자료 받기
      </Link>
    </section>
  );
}

/** 모바일 전체공고 목록 */
export function MobileAllPostings() {
  return (
    <section aria-labelledby="all-postings-heading">
      <h2 id="all-postings-heading" className="text-lg leading-[25px] font-semibold text-[#333]">
        전체공고
      </h2>
      <p className="mt-1 text-sm text-[#999]">자소서 문항부터 지원자 스펙까지 확인해 보세요</p>

      <ul className="mt-4">
        {MOCK_JOB_POSTINGS.map((posting) => (
          <li key={posting.id} className="border-b border-[#eee]">
            <Link href={ROUTES.jobDetail(posting.id)} className="flex items-center gap-4 py-4">
              <CompanyLogo companyName={posting.companyName} className="h-12 w-[84px] text-lg" />
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-[#333]">{posting.companyName}</p>
                <p className="truncate text-[13px] text-[#555]">
                  {posting.positions.map((position) => position.name).join(", ")}
                </p>
                <p className="text-[13px] text-[#555]">~ {formatDateTime(posting.endAt)}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
