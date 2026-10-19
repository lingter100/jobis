import Link from "next/link";
import { ChevronDown, Star } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_RECOMMEND_TOPICS } from "@/features/home/mocks/home";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { formatShortDeadline } from "@/lib/date";
import { cn } from "@/lib/utils";

/** "○○에 관심 있는 ○○ 취준생을 위한 공고 추천" */
export function RecommendSection() {
  return (
    <section aria-labelledby="recommend-heading">
      <div className="flex items-end justify-between">
        <h2 id="recommend-heading" className="text-2xl leading-[34px] font-bold text-[#333]">
          <InterestSelect label="IT·인터넷" /> 에 관심 있는
          <br />
          <InterestSelect label="잡이스대학교" /> 취준생을 위한 공고 추천
        </h2>
        <span className="rounded-full bg-ivory px-3 py-0.5 text-[11px] font-semibold tracking-wide text-[#999]">
          SPONSORED
        </span>
      </div>

      <div className="mt-10 flex gap-6">
        <ul className="grid flex-1 grid-cols-2 gap-6 lg:grid-cols-3">
          {MOCK_JOB_POSTINGS.map((posting) => (
            <li key={posting.id}>
              <Link
                href={ROUTES.jobDetail(posting.id)}
                className="relative flex h-[200px] flex-col rounded-lg border border-[#ddd] p-5 hover:border-primary"
              >
                <Star
                  aria-hidden
                  className="absolute top-4 right-4 size-5 fill-[#ddd] text-[#ddd]"
                />
                <CompanyLogo companyName={posting.companyName} className="size-10 text-lg" />
                <div className="mt-3 flex gap-1">
                  {[posting.companyType, ...posting.employmentTypes].map((tag) => (
                    <span key={tag} className="rounded bg-accent px-2 py-0.5 text-xs text-primary">
                      {tag}
                    </span>
                  ))}
                </div>
                <p className="mt-2 text-[15px] font-bold text-[#333]">{posting.companyName}</p>
                <p className="truncate text-sm text-[#555]">{posting.title}</p>
                <p className="text-sm text-[#555]">{formatShortDeadline(posting.endAt)}</p>
              </Link>
            </li>
          ))}
        </ul>

        <ul className="hidden w-[282px] shrink-0 rounded-lg bg-ivory p-2 lg:block">
          {MOCK_RECOMMEND_TOPICS.map((topic, index) => (
            <li key={topic}>
              <button
                type="button"
                className={cn(
                  "w-full rounded-md px-3 py-5 text-left text-[15px] text-[#333]",
                  index === 0 && "bg-white font-semibold",
                )}
              >
                {topic}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function InterestSelect({ label }: { label: string }) {
  return (
    <button
      type="button"
      className="inline-flex items-center text-primary underline underline-offset-4"
    >
      {label}
      <ChevronDown aria-hidden className="size-5" />
    </button>
  );
}
