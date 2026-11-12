"use client";

import { useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_COMPANY_APPLY_STATS } from "@/features/company/mocks/companies";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";

/** 전공(필수)·학교(선택)로 선배들이 많이 지원한 기업·직무를 찾는다. */
export function RecommendBoard() {
  const [major, setMajor] = useState("");
  const [university, setUniversity] = useState("");
  const [searched, setSearched] = useState(false);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSearched(Boolean(major.trim()));
  };

  return (
    <section className="flex min-h-[600px] bg-white px-5 pt-2 pb-16">
      <div className="flex w-full max-w-[900px] flex-col">
        <form
          role="search"
          onSubmit={handleSubmit}
          className="my-4 flex flex-col items-center gap-2 md:flex-row"
        >
          <div className="flex w-full flex-col rounded-md border border-[#e2e2de] bg-white px-3 focus-within:border-[#1c1d22] md:h-[42px] md:flex-1 md:flex-row md:items-center md:justify-between">
            <SearchField
              name="major"
              placeholder="전공을 선택해 주세요(필수)"
              value={major}
              onChange={setMajor}
            />
            <SearchField
              name="university"
              placeholder="학교를 선택해 주세요(선택)"
              value={university}
              onChange={setUniversity}
            />
          </div>
          <button
            type="submit"
            className="h-9 w-20 shrink-0 rounded-md bg-[#1c1d22] text-[13px] font-semibold text-white hover:bg-[#33353d]"
          >
            검색
          </button>
        </form>

        {searched ? (
          <>
            <p className="mb-2 flex w-full items-center gap-2 text-[13px] text-[#5c5e68]">
              <span className="rounded-[5px] border border-[#e2e2de] bg-white px-1.5 py-0.5 text-xs font-medium text-[#5c5e68]">
                예시 데이터
              </span>
              실제 지원 통계가 아닌 화면 예시예요.
            </p>
            <ol className="grid w-full border-t border-[#ececea] md:grid-cols-2 md:gap-x-6">
              {MOCK_COMPANY_APPLY_STATS.map((stat, rank) => (
                <li key={stat.companyId}>
                  <Link
                    href={ROUTES.comingSoon}
                    className="flex items-center gap-3 border-b border-[#f0f0ee] px-1 py-2.5 hover:bg-[#f6f6f4]"
                  >
                    <span className="w-6 text-center text-[13px] font-semibold text-[#8a8c95] tabular-nums">
                      {rank + 1}
                    </span>
                    <CompanyLogo companyName={stat.companyName} className="size-9 text-sm" />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-[#1c1d22]">
                        {stat.companyName}
                      </span>
                      <span className="block truncate text-[13px] text-[#5c5e68]">
                        {stat.positionName} · 지원자 {stat.applicantCount}명
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="mb-5 flex h-[300px] items-center justify-center text-center text-[13px] leading-normal text-[#8a8c95]">
            전공과 학교를 선택 후 검색버튼을 클릭하면 기업 정보가 나옵니다 🧚🏼‍♀️
            <br />
            검색한 조건과 같은 사람들이 최근 가장 많이 지원한 회사 직무 순서대로 보여드려요.
          </p>
        )}
      </div>
    </section>
  );
}

type SearchFieldProps = {
  name: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
};

function SearchField({ name, placeholder, value, onChange }: SearchFieldProps) {
  return (
    <label className="relative flex h-10 items-center pl-6 md:flex-1">
      <Search aria-hidden className="absolute left-0 size-4 text-[#8a8c95]" />
      <span className="sr-only">{placeholder}</span>
      <input
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="h-full w-full bg-transparent text-[13px] outline-none placeholder:text-[#8a8c95]"
      />
    </label>
  );
}
