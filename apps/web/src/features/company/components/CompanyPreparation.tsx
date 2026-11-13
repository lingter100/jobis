"use client";

import { useState } from "react";
import Link from "next/link";
import { Copy, Download, ExternalLink, FilePenLine } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { getCompanyProfile } from "@/features/company/company-profiles";
import type { Company } from "@/features/company/api";

type Subsidiary = { name: string; business: string | null; address: string | null };
const sourceUrl = "https://www.data.go.kr/data/15043184/openapi.do";

function formatDate(value: string | null) {
  return value && /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}.${value.slice(4, 6)}.${value.slice(6, 8)}`
    : "미제공";
}

export function CompanyPreparation({
  company,
  subsidiaries,
  subsidiariesDate,
}: {
  company: Company;
  subsidiaries: Subsidiary[];
  subsidiariesDate: string | null;
}) {
  const [reason, setReason] = useState("");
  const [experience, setExperience] = useState("");
  const [evidence, setEvidence] = useState("");
  const [status, setStatus] = useState("");
  const areas = [...new Set(subsidiaries.map((row) => row.business).filter(Boolean))].slice(0, 6);
  const profile = getCompanyProfile(company.id);
  const memo = [
    `${company.name} 지원 준비 메모`,
    "",
    "[공개 자료에서 확인한 사실]",
    `기업명: ${company.name} / 법인등록번호: ${company.id}`,
    ...(profile
      ? [
          `[공식 공개자료 요약 · 확인일 ${profile.checkedAt}]`,
          profile.summary,
          ...profile.businesses.map((item) => `${item.name}: ${item.description}`),
          `직무 탐색 정보(현재 모집과 구분): ${profile.roles.map((item) => item.name).join(" · ")}`,
          ...(profile.values
            ? [
                `공식 인재상·핵심가치 요약: ${profile.values.summary}`,
                `공식 가치 키워드: ${profile.values.keywords.join(" · ")}`,
                `근거: ${profile.values.source.label} / ${profile.values.source.url}`,
              ]
            : []),
          ...(profile.news ?? []).map(
            (item) => `공식 사업 소식 (${item.date}): ${item.summary}\n근거: ${item.url}`,
          ),
          ...profile.sources.map((item) => `근거: ${item.label} / ${item.url}`),
          "",
        ]
      : []),
    company.business ? `주요 사업: ${company.business}` : null,
    company.industry ? `업종: ${company.industry}` : null,
    company.employees
      ? `직원 수: ${company.employees.toLocaleString()}명 (자료 갱신일 ${formatDate(company.updatedAt)})`
      : null,
    company.establishedAt ? `설립일: ${formatDate(company.establishedAt)}` : null,
    company.address ? `소재지: ${company.address}` : null,
    company.website ? `공식 홈페이지: ${company.website}` : null,
    `출처: ${company.source} / ${sourceUrl}`,
    `자료 갱신일: ${formatDate(company.updatedAt)}`,
    areas.length
      ? `연결대상 종속기업의 사업내용: ${areas.join(" · ")} (기준일 ${formatDate(subsidiariesDate)}, 본사 자체 사업과 구분)`
      : null,
    "",
    ...(profile
      ? [
          "[서비스에서 편집한 지원 준비 가이드 · 회사의 채용 요건·실제 기출문항이 아님]",
          `고객·이용 장면: ${profile.preparation.audience}`,
          `지원 분야: ${profile.preparation.focus}`,
          `준비 키워드: ${profile.preparation.keywords.join(" · ")}`,
          `경험 정리: ${profile.preparation.experience}`,
          `연습 질문: ${profile.preparation.question}`,
          ...(profile.news ?? []).map((item) => `사업 소식 연결 질문: ${item.question}`),
          "",
        ]
      : []),
    "[내가 직접 확인·작성한 내용]",
    `관심 사업·지원 이유: ${reason || "미작성"}`,
    `연결할 나의 경험·성과: ${experience || "미작성"}`,
    `직무 요건·공식 근거: ${evidence || "미작성"}`,
    "",
    "지원 전 확인: 실제 채용공고의 담당 업무·지원 자격·근무지·마감일·자소서 문항을 원문에서 확인하세요.",
  ]
    .filter((value) => value !== null)
    .join("\n");
  async function copyMemo() {
    try {
      await navigator.clipboard.writeText(memo);
      setStatus("기업 자료와 작성한 메모를 복사했습니다.");
    } catch {
      setStatus("복사하지 못했습니다. 메모 파일 내려받기를 이용해 주세요.");
    }
  }
  function downloadMemo() {
    const url = URL.createObjectURL(new Blob([memo], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `기업조사-${company.id}.txt`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("메모 파일 내려받기를 시작했습니다.");
  }
  return (
    <section className="border-t border-[#ececea] pt-5">
      <div className="mb-4 flex items-start gap-2">
        <FilePenLine className="mt-0.5 size-4 shrink-0 text-[#8a8c95]" />
        <div>
          <h3 className="text-[13px] font-semibold text-[#5c5e68]">이 기업에 지원하기 전에</h3>
          <p className="mt-1 text-xs leading-5 text-[#8a8c95]">
            기업 사실을 나의 경험과 연결해 지원동기를 준비하세요.
          </p>
        </div>
      </div>
      <div className="space-y-3 text-[13px] text-[#5c5e68]">
        <label className="block font-medium" htmlFor={`company-reason-${company.id}`}>
          1. 관심 있는 사업과 지원 이유
          <textarea
            id={`company-reason-${company.id}`}
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setStatus("");
            }}
            maxLength={2000}
            rows={2}
            placeholder="어떤 제품·사업에 관심이 있으며, 왜 이 기업인가요?"
            className="mt-1.5 block w-full resize-y rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] leading-6 font-normal text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          />
        </label>
        <label className="block font-medium" htmlFor={`company-experience-${company.id}`}>
          2. 직무에 연결할 나의 경험
          <textarea
            id={`company-experience-${company.id}`}
            value={experience}
            onChange={(event) => {
              setExperience(event.target.value);
              setStatus("");
            }}
            maxLength={3000}
            rows={2}
            placeholder="관련 프로젝트에서 맡은 역할·행동·성과를 적어보세요."
            className="mt-1.5 block w-full resize-y rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] leading-6 font-normal text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          />
        </label>
        <label className="block font-medium" htmlFor={`company-evidence-${company.id}`}>
          3. 채용 요건과 근거 자료
          <textarea
            id={`company-evidence-${company.id}`}
            value={evidence}
            onChange={(event) => {
              setEvidence(event.target.value);
              setStatus("");
            }}
            maxLength={2000}
            rows={2}
            placeholder="공고의 필수 역량, 직무 소개·채용 페이지의 주소와 확인 날짜"
            className="mt-1.5 block w-full resize-y rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] leading-6 font-normal text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
          />
        </label>
      </div>
      <p className="mt-3 text-xs leading-5 text-[#8a8c95]">
        이 메모는 서버에 저장되지 않습니다. 창을 닫기 전에 복사하거나 내려받으세요.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          onClick={copyMemo}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#1c1d22] px-3 text-[13px] font-semibold text-white hover:bg-[#33353d]"
        >
          <Copy className="size-3.5" />
          기업 자료와 메모 복사
        </button>
        <button
          onClick={downloadMemo}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          <Download className="size-3.5" />
          메모 내려받기
        </button>
        <Link
          href={ROUTES.coverLetterNew}
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          자소서 직접 작성 <ExternalLink className="size-3.5" />
        </Link>
      </div>
      <p role="status" className="mt-2 text-xs text-[#1f7a63]">
        {status}
      </p>
      <p className="text-[11px] leading-5 text-[#8a8c95]">
        자소서 편집기에는 자동 입력되지 않습니다. 복사한 메모를 참고해 직접 작성하세요.
      </p>
    </section>
  );
}

export function CompanySources({ company }: { company: Company }) {
  return (
    <section>
      <h3 className="mb-3 text-[13px] font-semibold text-[#5c5e68]">
        직무·인재상·복지를 알아볼 공식 채널
      </h3>
      <div className="grid gap-2 sm:grid-cols-2">
        {company.website && (
          <a
            href={company.website}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-[#ececea] px-3.5 py-3 hover:bg-[#f6f6f4]"
          >
            <span className="flex items-center justify-between text-[13px] font-semibold text-[#1c1d22]">
              기업 공식 홈페이지
              <ExternalLink className="size-3.5" />
            </span>
            <p className="mt-1 text-xs leading-5 text-[#8a8c95]">
              대표 제품·서비스, 사업 방향, 인재상과 채용 메뉴를 확인하세요.
            </p>
          </a>
        )}
      </div>
      <p className="mt-1 text-xs leading-5 text-[#8a8c95]">
        공식 홈페이지의 채용·인재 메뉴에서 직무 소개, 인재상, 채용 절차와 복리후생을 확인하세요.
      </p>
    </section>
  );
}

export function CompanyBusinessAreas({ subsidiaries }: { subsidiaries: Subsidiary[] }) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("");
  const [count, setCount] = useState(6);
  const groups = new Map<string, number>();
  for (const sub of subsidiaries)
    if (sub.business) groups.set(sub.business, (groups.get(sub.business) ?? 0) + 1);
  const areas = [...groups].sort((a, b) => b[1] - a[1]);
  const filtered = subsidiaries.filter(
    (sub) =>
      (!area || sub.business === area) &&
      `${sub.name} ${sub.business ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-1.5" role="group" aria-label="종속기업 사업내용 필터">
        <button
          aria-pressed={!area}
          onClick={() => {
            setArea("");
            setCount(6);
          }}
          className={`rounded-full border px-3 py-1 text-xs ${!area ? "border-[#1c1d22] bg-[#1c1d22] font-semibold text-white" : "border-[#e2e2de] text-[#5c5e68] hover:bg-[#f6f6f4]"}`}
        >
          전체 {subsidiaries.length}
        </button>
        {areas.slice(0, 8).map(([label, total]) => (
          <button
            key={label}
            aria-pressed={area === label}
            onClick={() => {
              setArea(label);
              setCount(6);
            }}
            className={`rounded-full border px-3 py-1 text-xs ${area === label ? "border-[#1c1d22] bg-[#1c1d22] font-semibold text-white" : "border-[#e2e2de] text-[#5c5e68] hover:bg-[#f6f6f4]"}`}
          >
            {label} {total}
          </button>
        ))}
      </div>
      <label className="sr-only" htmlFor="subsidiary-search">
        종속기업명 또는 사업내용 검색
      </label>
      <input
        id="subsidiary-search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setCount(6);
        }}
        placeholder="기업명 또는 사업내용으로 좁혀보기"
        className="mb-3 h-9 w-full rounded-md border border-[#e2e2de] px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]"
      />
      <p className="mb-2 text-xs text-[#8a8c95]">
        검색 결과 {filtered.length}곳 · 건수는 조회된 종속기업 수이며 사업 비중을 뜻하지 않습니다.
      </p>
      <ul className="divide-y divide-[#f0f0ee] border-y border-[#f0f0ee]">
        {filtered.slice(0, count).map((sub) => (
          <li key={sub.name} className="py-3">
            <h4 className="text-sm font-semibold">{sub.name}</h4>
            {sub.business && <p className="mt-1 text-[13px] text-[#5c5e68]">{sub.business}</p>}
            {sub.address && <p className="mt-1 text-xs text-[#8a8c95]">{sub.address}</p>}
          </li>
        ))}
      </ul>
      {!filtered.length && (
        <p className="py-4 text-center text-[13px] text-[#8a8c95]">
          조건에 맞는 종속기업이 없습니다.
        </p>
      )}
      {count < filtered.length && (
        <button
          onClick={() => setCount((value) => value + 6)}
          className="mt-3 h-9 rounded-md border border-[#d8d8d4] bg-white px-3 text-[13px] font-semibold text-[#1c1d22] hover:bg-[#f6f6f4]"
        >
          사업 관련 기업 더 보기
        </button>
      )}
    </>
  );
}
