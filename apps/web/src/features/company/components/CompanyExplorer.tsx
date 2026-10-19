"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";

import { Container } from "@/components/common/Container";
import { CompanyLogoTile } from "@/features/company/components/CompanyLogoTile";
import { HotApplyCompanies } from "@/features/company/components/HotApplyCompanies";
import { MOCK_COMPANIES } from "@/features/company/mocks/companies";
import type { CompanySummary } from "@/features/company/types";

/** 기업정보: 검색 + 실시간 많이 지원하는 + 지금 인기 있는 + 더 많은 기업 */
export function CompanyExplorer() {
  const [keyword, setKeyword] = useState("");
  const companies = useMemo(() => {
    const text = keyword.trim();
    return text ? MOCK_COMPANIES.filter((company) => company.name.includes(text)) : MOCK_COMPANIES;
  }, [keyword]);

  return (
    <>
      <Container size="content" className="pt-10 md:pt-16">
        <div className="mb-8">
          <span className="inline-block rounded bg-accent px-2 text-sm text-primary">데이터랩</span>
          <h1 className="mt-1.5 mb-2 text-xl font-bold text-[#333] md:text-2xl">
            기업정보를 확인해 보세요 ✔️
          </h1>
          <p className="mb-4 text-sm text-[#555] md:text-base">
            기업별 연봉, 사업 분석, 채용 현황 등 최신 기업정보와 지원자 스펙 및 합격 후기 분석까지
            <br className="hidden md:block" /> 잡이스 데이터랩에서 핵심 취업 인사이트를 확인하세요.
          </p>
          <form role="search" onSubmit={(event) => event.preventDefault()} className="relative">
            <label htmlFor="company-keyword" className="sr-only">
              기업 검색
            </label>
            <input
              id="company-keyword"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="기업을 검색해 보세요"
              className="h-10 w-full rounded bg-[#f4f4f4] pr-11 pl-4 text-sm outline-none placeholder:text-[#999]"
            />
            <Search
              aria-hidden
              className="absolute top-1/2 right-4 size-5 -translate-y-1/2 text-[#999]"
            />
          </form>
        </div>
        <HotApplyCompanies />
      </Container>

      <div className="flex-1 bg-[#f8f8f8] pt-10 pb-10">
        <Container size="content">
          <CompanyTileSection title="지금 인기 있는 👍" companies={MOCK_COMPANIES} />
          <CompanyTileSection
            title="더 많은 기업 살펴보기 🔎"
            companies={companies}
            emptyText="검색한 기업이 없어요."
          />
        </Container>
      </div>
    </>
  );
}

type CompanyTileSectionProps = {
  title: string;
  companies: CompanySummary[];
  emptyText?: string;
};

function CompanyTileSection({ title, companies, emptyText }: CompanyTileSectionProps) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-base font-semibold text-[#333]">{title}</h2>
      {companies.length > 0 ? (
        <ul className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-8">
          {companies.map((company) => (
            <li key={company.id}>
              <CompanyLogoTile company={company} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-10 text-center text-sm text-muted-foreground">{emptyText}</p>
      )}
    </section>
  );
}
