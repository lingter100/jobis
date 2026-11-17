"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, Search, X, CircleAlert } from "lucide-react";
import { Container } from "@/components/common/Container";
import { ROUTES } from "@/constants/routes";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { CompanyDetailScroll } from "@/features/company/components/CompanyDetailScroll";
import { CompanyProfile } from "@/features/company/components/CompanyProfile";
import { getCompanyProfile } from "@/features/company/company-profiles";
import { CompanyInsights } from "@/features/company/components/CompanyInsights";
import { CompanyBrand } from "@/features/company/components/CompanyBrand";
import { useCompanies, type Company } from "@/features/company/api";
import { useJobPostings } from "@/features/job-posting/api";
import { formatDateTime } from "@/lib/date";

// keyword: 기업 자료의 법인명으로 찾는다. label: 화면에는 아래 목록과 같은 이름으로 보인다.
const suggestions = [
  { label: "삼성전자", keyword: "삼성전자" },
  { label: "현대자동차", keyword: "현대자동차" },
  { label: "네이버", keyword: "네이버" },
  { label: "카카오", keyword: "카카오" },
  { label: "LG전자", keyword: "엘지전자" },
];
const tones = ["bg-[#f1f1ee] text-[#1c1d22]", "bg-[#f6f6f4] text-[#5c5e68]"];

function dateLabel(value: string | null) {
  return value && /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}.${value.slice(4, 6)}.${value.slice(6, 8)}`
    : "미제공";
}
function nameKey(value: string) {
  return value.replace(/주식회사|\(주\)|㈜|\s/g, "").toLocaleLowerCase();
}

export function CompanyExplorer() {
  const [input, setInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [revision, setRevision] = useState(0);
  const [validation, setValidation] = useState("");
  const state = useCompanies("", 1, revision);
  const [searchPage, setSearchPage] = useState(1);
  const searchState = useCompanies(keyword || null, searchPage, revision);
  const previewState = keyword ? searchState : state;
  // "기업 바로 찾아보기"에 이미 나온 기업은 아래 목록에서 다시 보이지 않게 뺀다.
  const quickIds = new Set(
    state.status === "ready" ? state.data.quickItems?.map((company) => company.id) : [],
  );
  const moreItems =
    state.status === "ready" ? state.data.items.filter((company) => !quickIds.has(company.id)) : [];
  function search(value: string) {
    const next = value.trim();
    if (next.length < 2) {
      setValidation("기업명을 두 글자 이상 입력해 주세요.");
      return;
    }
    setValidation("");
    setInput(next);
    setKeyword(next);
    setSearchPage(1);
    setRevision((value) => value + 1);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    search(input);
  }

  return (
    <div className="flex-1 bg-background pb-20 text-foreground">
      <section className="bg-white">
        <Container size="content" className="pt-5 pb-6 md:pt-7">
          <h2 className="sr-only">기업정보</h2>
          <p className="text-[13px] leading-6 text-[#5c5e68]">
            지원할 기업의 주요 사업과 직무·채용 정보를 확인하세요.
          </p>
          <form role="search" onSubmit={submit} className="relative mt-4">
            <Search aria-hidden className="hidden" />
            <label className="sr-only" htmlFor="company-keyword">
              기업명 검색
            </label>
            <input
              id="company-keyword"
              value={input}
              maxLength={60}
              onChange={(event) => setInput(event.target.value)}
              aria-invalid={!!validation}
              aria-describedby={validation ? "company-validation" : undefined}
              placeholder="궁금한 기업의 이름을 입력해 주세요"
              className="h-9 w-full rounded-md border border-[#e2e2de] bg-white pr-24 pl-4 text-[13px] text-[#1c1d22] outline-none placeholder:text-[#8a8c95] hover:border-[#c9c9c4] focus:border-[#1c1d22]"
            />
            <button
              type="submit"
              className="absolute top-0 right-0 flex h-9 items-center justify-center gap-1.5 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
            >
              <Search aria-hidden className="size-4" />
              <span>검색</span>
            </button>
          </form>
          {validation && (
            <p id="company-validation" role="alert" className="mt-2 text-[13px] text-[#b0452f]">
              {validation}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="mr-1 text-[#8a8c95]">바로 검색</span>
            {suggestions.map(({ label, keyword: name }) => (
              <button
                key={name}
                onClick={() => search(name)}
                className="rounded-full border border-[#e2e2de] px-3 py-1 text-[#5c5e68] hover:border-[#c9c9c4] hover:bg-[#f6f6f4] hover:text-[#1c1d22]"
              >
                {label}
              </button>
            ))}
          </div>
          {keyword && (
            <button
              type="button"
              onClick={() => {
                setKeyword("");
                setInput("");
                setSearchPage(1);
                setValidation("");
              }}
              className="mt-3 inline-flex h-8 items-center gap-1.5 rounded-[5px] px-2 text-[13px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
            >
              <X aria-hidden className="size-4" />
              검색 초기화
            </button>
          )}
          {previewState.status === "ready" && previewState.data.items.length > 0 && (
            <section className="mt-8" aria-label="검색 기업 미리보기">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[13px] font-semibold text-[#5c5e68]">
                  {keyword
                    ? `‘${keyword}’ 검색 결과 ${previewState.data.total}건`
                    : "주요 기업 살펴보기"}
                </h2>
              </div>
              <div
                className={
                  keyword
                    ? "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-8"
                    : "grid gap-2 md:grid-cols-2"
                }
              >
                {(keyword ? previewState.data.items : previewState.data.items.slice(0, 2)).map(
                  (company, index) => (
                    <CompanyCard
                      key={company.id}
                      company={company}
                      tone={tones[index % tones.length]}
                      featured={!keyword}
                      detailsUnavailable={!!previewState.data.detailsUnavailable}
                    />
                  ),
                )}
              </div>
              {keyword && previewState.data.total > previewState.data.pageSize && (
                <nav
                  aria-label="기업명 검색 결과 페이지"
                  className="mt-3 flex items-center justify-center gap-4 text-xs"
                >
                  <button
                    disabled={searchPage === 1}
                    onClick={() => setSearchPage((value) => value - 1)}
                    className="rounded-md border border-[#d8d8d4] px-3 py-1 hover:bg-[#f6f6f4] disabled:opacity-30"
                  >
                    이전
                  </button>
                  <span>
                    {searchPage} / {Math.ceil(previewState.data.total / previewState.data.pageSize)}
                  </span>
                  <button
                    disabled={searchPage * previewState.data.pageSize >= previewState.data.total}
                    onClick={() => setSearchPage((value) => value + 1)}
                    className="rounded-md border border-[#d8d8d4] px-3 py-1 hover:bg-[#f6f6f4] disabled:opacity-30"
                  >
                    다음
                  </button>
                </nav>
              )}
            </section>
          )}
          {keyword && searchState.status === "loading" && (
            <p role="status" className="mt-5 text-[13px] text-[#8a8c95]">
              기업 검색 중…
            </p>
          )}
          {keyword && searchState.status === "error" && (
            <p role="alert" className="mt-5 text-[13px] text-[#b0452f]">
              {searchState.message}{" "}
              <button
                type="button"
                onClick={() => setRevision((value) => value + 1)}
                className="min-h-9 px-2 font-semibold underline underline-offset-2"
              >
                다시 검색
              </button>
            </p>
          )}
          {keyword && searchState.status === "ready" && !searchState.data.items.length && (
            <p role="status" className="mt-5 text-[13px] text-[#8a8c95]">
              확인된 기업 목록에 검색 결과가 없습니다. 다른 기업명으로 검색해 주세요.
            </p>
          )}
        </Container>
      </section>

      <div className="border-t border-[#ececea] bg-white pt-6 pb-12">
        <Container size="content">
          {state.status !== "error" &&
            (state.status === "loading" || !!state.data.quickItems?.length) && (
              <section className="mb-8" aria-labelledby="quick-company-heading">
                <h2
                  id="quick-company-heading"
                  className="mb-3 text-[13px] font-semibold text-[#5c5e68]"
                >
                  기업 바로 찾아보기
                </h2>
                <div className="grid grid-cols-4 overflow-hidden rounded border border-[#ececea] bg-white md:grid-cols-8">
                  {state.status === "ready"
                    ? state.data.quickItems?.map((company, index) => (
                        <CompanyCard
                          key={company.id}
                          company={company}
                          tone={tones[index % tones.length]}
                          detailsUnavailable={!!state.data.detailsUnavailable}
                        />
                      ))
                    : Array.from({ length: 8 }, (_, index) => (
                        <div
                          key={index}
                          aria-hidden
                          className="h-[100px] animate-pulse border-r border-[#ececea] bg-[#f6f6f4]"
                        />
                      ))}
                </div>
              </section>
            )}
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="sr-only">기업 탐색</p>
              <h2 className="text-[13px] font-semibold text-[#5c5e68]">더 많은 기업 살펴보기</h2>
            </div>
          </div>
          <div aria-live="polite" aria-busy={state.status === "loading"}>
            {state.status === "loading" && (
              <div role="status">
                <span className="sr-only">기업정보를 불러오는 중입니다.</span>
                <div className="grid grid-cols-3 gap-0 overflow-hidden rounded border border-[#ececea] bg-white sm:grid-cols-4 md:grid-cols-8">
                  {Array.from({ length: 6 }, (_, index) => (
                    <div
                      key={index}
                      className="h-28 animate-pulse border border-[#ececea] bg-white p-3"
                    >
                      <div className="size-12 rounded-md bg-muted" />
                      <div className="mt-5 h-5 w-32 rounded bg-muted" />
                      <div className="mt-4 h-3 w-44 rounded bg-muted" />
                      <div className="mt-8 h-3 w-24 rounded bg-muted" />
                    </div>
                  ))}
                </div>
              </div>
            )}
            {state.status === "error" && (
              <div role="alert" className="py-16 text-center">
                <CircleAlert className="mx-auto size-6 text-[#b0452f]" />
                <h3 className="mt-3 text-[15px] font-semibold">기업정보를 불러오지 못했어요</h3>
                <p className="mt-2 text-[13px] text-[#5c5e68]">{state.message}</p>
                <button
                  onClick={() => setRevision((value) => value + 1)}
                  className="mt-4 h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d]"
                >
                  다시 불러오기
                </button>
              </div>
            )}
            {state.status === "ready" && (
              <>
                {!!state.data.unavailableCount && (
                  <p role="status" className="mb-3 text-xs text-[#5c5e68]">
                    일부 기업 정보를 불러오지 못했습니다.{" "}
                    <button className="underline" onClick={() => setRevision((value) => value + 1)}>
                      다시 불러오기
                    </button>
                  </p>
                )}
                {state.data.truncated && (
                  <p role="status" className="mb-4 text-[13px] text-[#5c5e68]">
                    검색 범위가 넓어 원본 1,000행 안에서 확인한 기업만 표시합니다. 더 정확한
                    기업명을 입력해 주세요.
                  </p>
                )}
                {state.data.items.length === 0 ? (
                  <div className="py-16 text-center">
                    <Search className="mx-auto size-6 text-[#b5b6bb]" />
                    <h3 className="mt-3 text-[15px] font-semibold">기업 목록을 찾지 못했어요</h3>
                    <p className="mt-2 text-[13px] text-[#5c5e68]">잠시 후 다시 불러와 주세요.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-0 overflow-hidden rounded border border-[#ececea] bg-white sm:grid-cols-4 md:grid-cols-8">
                    {moreItems.map((company, index) => (
                      <CompanyCard
                        key={`${company.id}:${company.updatedAt}`}
                        company={company}
                        tone={tones[index % tones.length]}
                        detailsUnavailable={!!state.data.detailsUnavailable}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <p className="mt-8 text-xs leading-5 text-[#8a8c95]">
            공식 기업 자료로 법인을 확인한 기업을 표시하며, 개별 매장·대리점과 과거 동명 법인은
            제외합니다. 현재 공고 접수 여부와 관계없이 기업정보를 볼 수 있습니다.
            <br />
            기본정보: 금융위원회 · 공공데이터포털 | 사업·직무: 기업 공식 공개자료 요약. 확인일과
            출처는 기업 상세에 표시합니다. 공식 로고·사이트 아이콘을 사용하며, 원본을 확인할 수 없는
            기업은 약자로 표시합니다.
            <br />
            검색 결과에는 유사한 이름의 별도 법인이 포함될 수 있습니다. 채용공고는 법인 표기를
            제외한 기업명이 일치할 때 연결합니다.
          </p>
        </Container>
      </div>
    </div>
  );
}

function CompanyCard({
  company,
  tone,
  featured = false,
  detailsUnavailable = false,
}: {
  company: Company;
  tone: string;
  featured?: boolean;
  detailsUnavailable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const profile = getCompanyProfile(company.id);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          title={company.name}
          aria-label={`${company.name} 기업정보 보기`}
          className={
            featured
              ? "group flex min-h-36 w-full items-center gap-5 rounded-md border border-[#ececea] bg-white px-5 py-4 text-left transition hover:border-[#c9c9c4] focus-visible:outline-2 focus-visible:outline-primary"
              : "group flex h-[100px] w-full min-w-0 flex-col items-center justify-center border-r border-b border-[#ececea] bg-white px-2 text-center transition hover:bg-[#f6f6f4] focus-visible:outline-2 focus-visible:outline-primary"
          }
        >
          <CompanyBrand
            companyId={company.id}
            name={company.name}
            website={company.website}
            featured={featured}
            tone={tone}
          />
          {featured ? (
            <>
              <div className="min-w-0 text-xs leading-6 text-[#5c5e68]">
                <h3 className="truncate text-sm font-semibold text-[#1c1d22]">{company.name}</h3>
                <p className="truncate">
                  {profile?.sector || company.industry || "기업 정보 살펴보기"}
                </p>
                {(profile?.summary || !detailsUnavailable) && (
                  <p className="line-clamp-2 leading-5">
                    {profile?.summary || `설립일 ${dateLabel(company.establishedAt)}`}
                  </p>
                )}
                {/* 인증키가 없는 서버는 값을 받아 오지 않았으므로 "미제공"으로 단정하지 않는다. */}
                {!detailsUnavailable && (
                  <p>
                    직원 수{" "}
                    {company.employees ? `${company.employees.toLocaleString()}명` : "미제공"}
                  </p>
                )}
              </div>
              <ChevronRight className="ml-auto hidden size-4 shrink-0 text-[#b5b6bb] sm:block" />
            </>
          ) : (
            <h3 className="mt-1 line-clamp-2 min-h-10 w-full text-xs leading-5 font-medium text-[#1c1d22] sm:text-sm">
              {company.name}
            </h3>
          )}
        </button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-md p-0 sm:max-w-2xl"
      >
        <button
          onClick={() => setOpen(false)}
          aria-label="기업 상세 닫기"
          className="absolute top-3 right-3 z-20 flex size-9 items-center justify-center bg-transparent text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="size-5" />
        </button>
        <CompanyDetailScroll>
          <DialogHeader>
            <CompanyBrand
              companyId={company.id}
              name={company.name}
              website={company.website}
              featured
            />
            <DialogTitle className="pr-5 text-[15px] leading-tight">{company.name}</DialogTitle>
            <DialogDescription>
              {company.englishName || company.industry || "금융위원회 공개 기업정보"}
            </DialogDescription>
          </DialogHeader>
          <CompanyProfile companyId={company.id} />
          {open && <CompanyJobs company={company} />}
          {open && (
            <CompanyInsights companyId={company.id} detailsUnavailable={detailsUnavailable} />
          )}
          {!detailsUnavailable && (
            <details className="border-t border-[#ececea] pt-4">
              <summary className="cursor-pointer text-[13px] font-semibold text-[#5c5e68]">
                법인 기본정보
              </summary>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
                {[
                  ["대표자", company.ceo],
                  ["설립일", dateLabel(company.establishedAt)],
                  ["업종", company.industry],
                  ["자료 갱신일", dateLabel(company.updatedAt)],
                ]
                  .filter(([, value]) => value && value !== "미제공")
                  .map(([label, value]) => (
                    <div key={label}>
                      <dt className="mb-0.5 text-xs text-[#8a8c95]">{label}</dt>
                      <dd className="font-medium break-words">{value || "미제공"}</dd>
                    </div>
                  ))}
              </dl>
            </details>
          )}
          <p className="border-t border-[#ececea] pt-4 text-[11px] leading-5 text-[#8a8c95]">
            출처: {company.source} · 법인등록번호 {company.id}
            <br />
            직원 수 등은 제공 자료 기준이며 현재 값과 다를 수 있습니다.
          </p>
        </CompanyDetailScroll>
      </DialogContent>
    </Dialog>
  );
}

function CompanyJobs({ company }: { company: Company }) {
  const state = useJobPostings();
  const [now] = useState(() => Date.now());
  const jobs =
    state.status === "ready"
      ? state.data.items.filter((posting) => nameKey(posting.companyName) === nameKey(company.name))
      : [];
  return (
    <section className="border-t border-[#ececea] pt-5">
      <h3 className="mb-2 text-[13px] font-semibold text-[#5c5e68]">
        연결된 채용공고{" "}
        <span className="text-[#0e7596]">{state.status === "ready" ? jobs.length : ""}</span>
      </h3>
      {state.status === "loading" ? (
        <p className="text-[13px] text-[#8a8c95]">채용공고 확인 중...</p>
      ) : state.status === "error" ? (
        <p className="text-[13px] text-[#8a8c95]">
          채용공고에 연결하지 못했습니다. 기업 기본정보는 정상 조회되었습니다.
        </p>
      ) : jobs.length ? (
        <ul className="divide-y divide-[#f0f0ee]">
          {jobs.map((posting) => {
            const starts = Date.parse(posting.startAt);
            const ends = Date.parse(posting.endAt);
            const upcoming = Number.isFinite(starts) && starts > now;
            const closed = !posting.isRolling && Number.isFinite(ends) && ends < now;
            const schedule = posting.isRolling
              ? "수시채용 · 원문에서 마감 확인"
              : Number.isFinite(ends)
                ? `${formatDateTime(posting.endAt)} 마감`
                : "마감일 확인 필요";
            return (
              <li key={posting.id} className="py-3">
                <div className="mb-2 flex flex-wrap gap-2 text-xs">
                  <span
                    className={`rounded-full px-2 py-0.5 ${closed ? "bg-[#f1f1ee] text-[#8a8c95]" : "bg-[#eaf5f1] text-[#1f7a63]"}`}
                  >
                    {closed
                      ? "마감"
                      : upcoming
                        ? "접수 예정"
                        : posting.isRolling
                          ? "수시채용"
                          : "접수 중"}
                  </span>
                  <span className="text-muted-foreground">
                    {posting.employmentTypes.join(" · ")}
                  </span>
                </div>
                <Link
                  className="text-sm font-semibold hover:text-[#0e7596]"
                  href={`/jobs/view/?id=${encodeURIComponent(posting.id)}`}
                >
                  {posting.title}
                </Link>
                <p className="mt-2 text-xs leading-5 text-muted-foreground">
                  모집 직무:{" "}
                  {posting.positions
                    .slice(0, 3)
                    .map((position) => position.name)
                    .join(" · ") || "원문 확인"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{schedule}</p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  <Link
                    className="inline-flex items-center gap-1 text-[#0e7596] hover:underline"
                    href={`/jobs/view/?id=${encodeURIComponent(posting.id)}`}
                  >
                    요건·문항 확인 <ArrowRight className="size-3" />
                  </Link>
                  {!closed && posting.positions.length > 0 && (
                    <Link
                      className="text-[#0e7596] underline underline-offset-2"
                      href={`${ROUTES.coverLetterNew}?jobId=${encodeURIComponent(posting.id)}&positionId=${encodeURIComponent(posting.positions[0].id)}`}
                    >
                      이 공고로 자소서 작성
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[13px] text-[#8a8c95]">이 기업명과 일치하는 수집 공고가 없습니다.</p>
      )}
    </section>
  );
}
