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
    <section className="flex min-h-[600px] justify-center bg-[#f8f8f8] px-4 pt-10 pb-[70px]">
      <div className="flex w-full max-w-[1200px] flex-col">
        <form
          role="search"
          onSubmit={handleSubmit}
          className="my-5 flex flex-col items-center gap-3 md:flex-row md:justify-center md:gap-5"
        >
          <div className="flex w-full flex-col rounded-[30px] bg-white px-6 md:h-[60px] md:w-[900px] md:flex-row md:items-center md:justify-between md:px-[60px]">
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
            className="h-10 w-20 shrink-0 rounded-[30px] bg-primary font-bold text-white hover:bg-primary/90"
          >
            검색
          </button>
        </form>

        {searched ? (
          <>
            <p className="mx-auto mb-3 flex w-full max-w-[900px] items-center gap-2 text-sm text-[#777]">
              <span className="rounded border border-[#ddd] bg-white px-2 py-0.5 text-xs font-semibold text-[#555]">
                예시 데이터
              </span>
              실제 지원 통계가 아닌 화면 예시예요.
            </p>
            <ol className="mx-auto grid w-full max-w-[900px] gap-2 md:grid-cols-2">
              {MOCK_COMPANY_APPLY_STATS.map((stat, rank) => (
                <li key={stat.companyId}>
                  <Link
                    href={ROUTES.comingSoon}
                    className="flex items-center gap-3 rounded-lg bg-white p-4 hover:shadow-md"
                  >
                    <span className="w-6 text-center font-bold text-primary">{rank + 1}</span>
                    <CompanyLogo companyName={stat.companyName} className="size-12 text-lg" />
                    <span className="min-w-0">
                      <span className="block font-semibold text-[#333]">{stat.companyName}</span>
                      <span className="block truncate text-sm text-[#777]">
                        {stat.positionName} · 지원자 {stat.applicantCount}명
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p className="mb-5 flex h-[300px] items-center justify-center text-center text-sm leading-normal text-slate-400 md:h-[500px] md:text-base">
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
    <label className="relative flex h-12 items-center pl-8 md:h-10 md:w-[350px]">
      <Search aria-hidden className="absolute left-0 size-5 text-[#999]" />
      <span className="sr-only">{placeholder}</span>
      <input
        name={name}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="h-full w-full outline-none placeholder:text-[#999]"
      />
    </label>
  );
}
