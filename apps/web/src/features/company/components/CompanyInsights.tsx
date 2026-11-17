"use client";

import { useEffect, useState } from "react";
import { AI_API_URL } from "@/features/job-posting/api";
import {
  CompanyPreparation,
  CompanySources,
} from "@/features/company/components/CompanyPreparation";
import { getCompanyProfile } from "@/features/company/company-profiles";
import type { Company } from "@/features/company/api";

type Insights = {
  company: Company;
  history: {
    date: string | null;
    employees: number | null;
    industry: string | null;
    business: string | null;
  }[];
  subsidiaries: { name: string; business: string | null; address: string | null }[];
  subsidiariesDate: string | null;
  subsidiariesUnavailable: boolean;
  subsidiariesTruncated: boolean;
};
function date(value: string | null) {
  return value && /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}.${value.slice(4, 6)}.${value.slice(6, 8)}`
    : "기준일 미제공";
}
function PendingNotice() {
  return (
    <section
      role="status"
      className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-3 text-[13px] leading-6 text-[#5c5e68]"
    >
      <p className="font-semibold text-[#1c1d22]">입사 전 기업 자료 연결을 준비하고 있습니다.</p>
      <p className="mt-1">
        금융위원회 기업기본정보가 연결되면 주요 사업·업종·직원 규모·평균 근속기간·본사 위치를 보여
        드립니다. 지금은 기업 공식 공개자료 요약과 채용공고만 확인할 수 있습니다.
      </p>
    </section>
  );
}

export function CompanyInsights({
  companyId,
  detailsUnavailable = false,
}: {
  companyId: string;
  /** 목록 응답이 이미 인증키 미설정을 알렸다면 실패할 요청을 보내지 않는다. */
  detailsUnavailable?: boolean;
}) {
  const [result, setResult] = useState<{ id: string; data: Insights } | null>(null);
  const [failed, setFailed] = useState<{ id: string; pending: boolean } | null>(null);
  const [revision, setRevision] = useState(0);
  const request = `${companyId}:${revision}`;
  useEffect(() => {
    if (detailsUnavailable) return;
    let disposed = false;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 25000);
    fetch(`${AI_API_URL}/api/v1/companies/${encodeURIComponent(companyId)}/insights`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        // 503은 서버에 제공기관 인증키가 없다는 뜻이라 다시 조회해도 같은 결과다.
        if (response.status === 503) throw new Error("pending");
        if (!response.ok) throw new Error();
        return response.json() as Promise<Insights>;
      })
      .then((data) => {
        if (!disposed) setResult({ id: request, data });
      })
      .catch((error: unknown) => {
        if (!disposed)
          setFailed({
            id: request,
            pending: error instanceof Error && error.message === "pending",
          });
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      disposed = true;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [companyId, request, detailsUnavailable]);
  if (detailsUnavailable || (failed?.id === request && failed.pending)) return <PendingNotice />;
  if (failed?.id === request)
    return (
      <section className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]">
        <p>입사 전 기업 자료를 불러오지 못했습니다.</p>
        <button
          className="mt-1 font-semibold text-[#1c1d22] underline"
          onClick={() => setRevision((value) => value + 1)}
        >
          다시 조회
        </button>
      </section>
    );
  if (result?.id !== request)
    return (
      <p role="status" className="animate-pulse py-5 text-[13px] text-[#8a8c95]">
        입사 전 알아볼 사업·근무 정보를 확인하고 있습니다…
      </p>
    );
  const data = result.data;
  const company = data.company;
  const industry = data.history.find((row) => row.industry);
  const business = data.history.find((row) => row.business);
  const profile = getCompanyProfile(companyId);
  const facts = [
    [
      "주요 사업",
      company.business || (business ? `${business.business} (${date(business.date)} 자료)` : null),
    ],
    [
      "업종",
      company.industry || (industry ? `${industry.industry} (${date(industry.date)} 자료)` : null),
    ],
    ["직원 규모", company.employees ? `${company.employees.toLocaleString()}명` : null],
    ["평균 근속기간 · 제공기관 원문", company.tenure],
    ["본사 위치", company.address],
  ].filter(([, value]) => value);
  return (
    <div className="space-y-6">
      {!profile && (company.business || business || company.industry || industry) && (
        <section>
          <h3 className="text-[15px] font-semibold">{company.name} 기업 소개</h3>
          {(company.business || business) && (
            <p className="mt-2 text-sm leading-7">{company.business || business?.business}</p>
          )}
          {(company.industry || industry) && (
            <p className="mt-2 text-sm leading-6">업종: {company.industry || industry?.industry}</p>
          )}
          <p className="mt-2 text-[11px] leading-5 text-[#8a8c95]">
            {company.source} · 사업 자료일{" "}
            {date(company.business ? company.updatedAt : (business?.date ?? null))} · 업종 자료일{" "}
            {date(company.industry ? company.updatedAt : (industry?.date ?? null))}
          </p>
        </section>
      )}
      <section className="border-t border-[#ececea] pt-5">
        <h3 className="mb-3 text-[13px] font-semibold text-[#5c5e68]">
          직원 규모·근속기간·본사 위치
        </h3>
        <dl className="grid gap-4 text-[13px] sm:grid-cols-2">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-[#8a8c95]">{label}</dt>
              <dd className="mt-0.5 leading-6 font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-5 text-[#8a8c95]">
          자료 갱신일 {date(company.updatedAt)} · 본사 위치는 실제 배치 근무지와 다를 수 있습니다.
        </p>
      </section>
      {!profile && <CompanySources company={company} />}
      <details className="border-t border-[#ececea] pt-4">
        <summary className="cursor-pointer text-[13px] font-semibold text-[#5c5e68]">
          이 기업으로 자소서 준비 메모 작성하기
        </summary>
        <div className="mt-4">
          <CompanyPreparation company={company} subsidiaries={[]} subsidiariesDate={null} />
        </div>
      </details>
    </div>
  );
}
