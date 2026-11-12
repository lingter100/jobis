import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { SectionHeader } from "@/features/home/components/SectionHeader";
import { MOCK_POPULAR_APPLIES, MOCK_SUGGESTED_COMPANIES } from "@/features/home/mocks/home";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";

export function PopularApplySection() {
  return (
    <section aria-label="실시간 많이 지원하는 기업">
      <SectionHeader
        title="실시간 많이 지원하는 🏃"
        aside={
          <Link
            href={ROUTES.comingSoon}
            className="flex items-center gap-1 text-[15px] text-[#1c1d22]"
          >
            <ExternalLink aria-hidden className="size-4" />
            기업정보 더 보기
          </Link>
        }
      />

      <div className="mt-6 flex gap-6">
        <ul className="grid flex-1 grid-cols-2 gap-6">
          {MOCK_POPULAR_APPLIES.map((apply) => (
            <li
              key={apply.id}
              className="flex h-[175px] items-center gap-6 rounded-md border border-[#e2e2de] px-6"
            >
              <div className="flex w-[120px] flex-col items-center text-center">
                <CompanyLogo companyName={apply.companyName} className="size-12 text-[15px]" />
                <p className="mt-3 text-[15px] font-semibold text-[#1c1d22]">{apply.companyName}</p>
                <p className="text-xs text-[#8a8c95]">{apply.positionName}</p>
              </div>
              <div className="flex flex-1 flex-col gap-1">
                <dl className="flex flex-col gap-1 text-sm">
                  <Stat label="지원자" value={`${apply.applicantCount} 명`} />
                  <Stat label="학점 평균" value={`${apply.gpaAverage} 점`} />
                  <Stat label="토익 평균" value={`${apply.toeicAverage} 점`} />
                </dl>
                <Link
                  href={ROUTES.comingSoon}
                  className="mt-2 flex h-9 items-center justify-center rounded-md border border-[#d8d8d4] text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
                >
                  자세히 보기
                </Link>
              </div>
            </li>
          ))}
        </ul>

        <SuggestionPanel title="이 기업은 어때요?" items={MOCK_SUGGESTED_COMPANIES} />
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-[#8a8c95]">{label}</dt>
      <dd className="text-[#1c1d22]">{value}</dd>
    </div>
  );
}

function SuggestionPanel({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="hidden w-[280px] shrink-0 rounded-md bg-[#f6f6f4] p-5 lg:block">
      <p className="font-semibold text-[#1c1d22]">{title}</p>
      <ul className="mt-6 flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item}>
            <Link
              href={ROUTES.comingSoon}
              className="block rounded-full border border-[#e2e2de] bg-white px-3 py-1.5 text-[13px] text-[#1c1d22]"
            >
              {item}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
