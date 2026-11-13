import Link from "next/link";

import { ROUTES } from "@/constants/routes";
import { ReloadButton, SectionHeader } from "@/features/home/components/SectionHeader";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";

/** 최근 게시된 공고 TOP 24 (PC 4열) */
export function RecentPostingsSection() {
  return (
    <section aria-label="최근 게시된 공고">
      <SectionHeader title="최근 게시된 공고 TOP 24" aside={<ReloadButton />} />
      <ul className="mt-6 grid grid-cols-2 gap-6 lg:grid-cols-4">
        {MOCK_JOB_POSTINGS.map((posting) => (
          <li key={posting.id}>
            <Link
              href={ROUTES.jobView(posting.id)}
              className="flex h-[119px] flex-col justify-center rounded-md bg-white px-5 hover:outline hover:outline-primary"
            >
              <p className="flex items-center gap-1.5 text-xs text-[#5c5e68]">
                <span aria-hidden className="size-1.5 rounded-full bg-mint" />
                {posting.writerCount.toLocaleString()}명 작성
              </p>
              <p className="mt-2 truncate text-[15px] text-[#1c1d22]">{posting.title}</p>
              <p className="text-[15px] font-semibold text-[#1c1d22]">{posting.companyName}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
