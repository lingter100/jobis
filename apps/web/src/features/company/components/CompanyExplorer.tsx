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

const suggestions = ["삼성전자", "현대자동차", "네이버", "카카오", "엘지전자"];
const tones = ["bg-accent text-primary", "bg-secondary text-navy"];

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
          <h1 className="text-2xl font-bold tracking-tight text-[#243746]">기업정보</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            기업별 기본정보, 주요 사업과 직무·채용 정보를 살펴보세요.
            <br />
            관심 있는 기업을 검색하고 취업에 필요한 정보를 확인해 보세요.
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
              className="h-12 w-full rounded-xl border border-[#d8e2eb] bg-white pr-12 pl-4 text-base outline-none placeholder:text-[#82909f] focus:border-primary focus:ring-2 focus:ring-primary/10"
            />
            <button
              type="submit"
              className="absolute top-0 right-0 flex h-12 w-12 items-center justify-center text-[#999] hover:text-primary"
            >
              <Search aria-hidden className="size-5" />
              <span className="sr-only">검색</span>
            </button>
          </form>
          {validation && (
            <p id="company-validation" role="alert" className="mt-2 text-sm text-red-600">
              {validation}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <span className="mr-1 text-muted-foreground">바로 검색</span>
            {suggestions.map((name) => (
              <button
                key={name}
                onClick={() => search(name)}
                className="rounded-full border border-border/60 bg-muted/50 px-3 py-1.5 text-muted-foreground transition hover:border-primary/30 hover:bg-accent hover:text-primary"
              >
                {name}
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
              className="mt-3 inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm text-primary hover:bg-accent"
            >
              <X aria-hidden className="size-4" />
              검색 초기화
            </button>
          )}
          {previewState.status === "ready" && previewState.data.items.length > 0 && (
            <section className="mt-8" aria-label="검색 기업 미리보기">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#333]">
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
                    className="rounded border border-border px-3 py-1 disabled:opacity-30"
                  >
                    이전
                  </button>
                  <span>
                    {searchPage} / {Math.ceil(previewState.data.total / previewState.data.pageSize)}
                  </span>
                  <button
                    disabled={searchPage * previewState.data.pageSize >= previewState.data.total}
                    onClick={() => setSearchPage((value) => value + 1)}
                    className="rounded border border-border px-3 py-1 disabled:opacity-30"
                  >
                    다음
                  </button>
                </nav>
              )}
            </section>
          )}
          {keyword && searchState.status === "loading" && (
            <p role="status" className="mt-5 text-sm text-muted-foreground">
              기업 검색 중…
            </p>
          )}
          {keyword && searchState.status === "error" && (
            <p role="alert" className="mt-5 text-sm text-destructive">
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
            <p role="status" className="mt-5 text-sm text-muted-foreground">
              확인된 기업 목록에 검색 결과가 없습니다. 다른 기업명으로 검색해 주세요.
            </p>
          )}
        </Container>
      </section>

      <div className="bg-[#f8f8f8] pt-10 pb-12">
        <Container size="content">
          {state.status !== "error" &&
            (state.status === "loading" || !!state.data.quickItems?.length) && (
              <section className="mb-8" aria-labelledby="quick-company-heading">
                <h2 id="quick-company-heading" className="mb-3 text-base font-semibold text-[#333]">
                  기업 바로 찾아보기
                </h2>
                <div className="grid grid-cols-4 overflow-hidden rounded border border-[#eee] bg-white md:grid-cols-8">
                  {state.status === "ready"
                    ? state.data.quickItems?.map((company, index) => (
                        <CompanyCard
                          key={company.id}
                          company={company}
                          tone={tones[index % tones.length]}
                        />
                      ))
                    : Array.from({ length: 8 }, (_, index) => (
                        <div
                          key={index}
                          aria-hidden
                          className="h-[100px] animate-pulse border-r border-[#eee] bg-muted/30"
                        />
                      ))}
                </div>
              </section>
            )}
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="sr-only">기업 탐색</p>
              <h2 className="text-base font-semibold">더 많은 기업 살펴보기 🔎</h2>
            </div>
          </div>
          <div aria-live="polite" aria-busy={state.status === "loading"}>
            {state.status === "loading" && (
              <div role="status">
                <span className="sr-only">기업정보를 불러오는 중입니다.</span>
                <div className="grid grid-cols-3 gap-0 overflow-hidden rounded border border-[#eee] bg-white sm:grid-cols-4 md:grid-cols-8">
                  {Array.from({ length: 6 }, (_, index) => (
                    <div
                      key={index}
                      className="h-28 animate-pulse border border-[#eee] bg-white p-3"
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
              <div
                role="alert"
                className="rounded-lg border border-border bg-white p-12 text-center"
              >
                <CircleAlert className="mx-auto size-9 text-muted-foreground" />
                <h3 className="mt-4 font-bold">기업정보를 불러오지 못했어요</h3>
                <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
                <button
                  onClick={() => setRevision((value) => value + 1)}
                  className="mt-6 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white"
                >
                  다시 불러오기
                </button>
              </div>
            )}
            {state.status === "ready" && (
              <>
                {!!state.data.unavailableCount && (
                  <p role="status" className="mb-3 text-xs text-amber-700">
                    일부 기업 정보를 불러오지 못했습니다.{" "}
                    <button className="underline" onClick={() => setRevision((value) => value + 1)}>
                      다시 불러오기
                    </button>
                  </p>
                )}
                {state.data.truncated && (
                  <p role="status" className="mb-4 text-sm text-amber-700">
                    검색 범위가 넓어 원본 1,000행 안에서 확인한 기업만 표시합니다. 더 정확한
                    기업명을 입력해 주세요.
                  </p>
                )}
                {state.data.items.length === 0 ? (
                  <div className="rounded-lg border border-border bg-white py-16 text-center">
                    <Search className="mx-auto size-9 text-muted-foreground/50" />
                    <h3 className="mt-4 font-bold">기업 목록을 찾지 못했어요</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      잠시 후 다시 불러와 주세요.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-0 overflow-hidden rounded border border-[#eee] bg-white sm:grid-cols-4 md:grid-cols-8">
                    {state.data.items.map((company, index) => (
                      <CompanyCard
                        key={`${company.id}:${company.updatedAt}`}
                        company={company}
                        tone={tones[index % tones.length]}
                      />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
          <p className="mt-8 text-xs leading-5 text-muted-foreground">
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
}: {
  company: Company;
  tone: string;
  featured?: boolean;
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
              ? "group flex min-h-36 w-full items-center gap-5 rounded-lg border border-[#eee] bg-white px-5 py-4 text-left transition hover:border-primary/30 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-primary"
              : "group flex h-[100px] w-full min-w-0 flex-col items-center justify-center border-r border-b border-[#eee] bg-white px-2 text-center transition hover:bg-[#fafafa] focus-visible:outline-2 focus-visible:outline-primary"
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
              <div className="min-w-0 text-xs leading-6 text-[#777]">
                <h3 className="truncate text-sm font-semibold text-[#333]">{company.name}</h3>
                <p className="truncate">
                  {profile?.sector || company.industry || "기업 정보 살펴보기"}
                </p>
                <p className="line-clamp-2 leading-5">
                  {profile?.summary || `설립일 ${dateLabel(company.establishedAt)}`}
                </p>
                <p>
                  직원 수 {company.employees ? `${company.employees.toLocaleString()}명` : "미제공"}
                </p>
              </div>
              <ChevronRight className="ml-auto hidden size-4 shrink-0 text-[#bbb] sm:block" />
            </>
          ) : (
            <h3 className="mt-1 line-clamp-2 min-h-10 w-full text-xs leading-5 font-medium text-[#344054] sm:text-sm">
              {company.name}
            </h3>
          )}
        </button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-lg p-0 sm:max-w-2xl"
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
            <DialogTitle className="pr-5 text-2xl leading-tight">{company.name}</DialogTitle>
            <DialogDescription>
              {company.englishName || company.industry || "금융위원회 공개 기업정보"}
            </DialogDescription>
          </DialogHeader>
          <CompanyProfile companyId={company.id} />
          {open && <CompanyJobs company={company} />}
          {open && <CompanyInsights companyId={company.id} />}
          <details className="rounded-lg border border-border p-4">
            <summary className="cursor-pointer text-sm font-medium">법인 기본정보</summary>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 rounded-md bg-muted/50 p-5 text-sm">
              {[
                ["대표자", company.ceo],
                ["설립일", dateLabel(company.establishedAt)],
                ["업종", company.industry],
                ["자료 갱신일", dateLabel(company.updatedAt)],
              ]
                .filter(([, value]) => value && value !== "미제공")
                .map(([label, value]) => (
                  <div key={label}>
                    <dt className="mb-1 text-xs text-muted-foreground">{label}</dt>
                    <dd className="font-medium break-words">{value || "미제공"}</dd>
                  </div>
                ))}
            </dl>
          </details>
          <p className="border-t border-border/60 pt-4 text-[11px] leading-5 text-muted-foreground">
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
    <section className="border-t border-border/60 pt-5">
      <h3 className="mb-3 font-bold">
        연결된 채용공고{" "}
        <span className="text-primary">{state.status === "ready" ? jobs.length : ""}</span>
      </h3>
      {state.status === "loading" ? (
        <p className="text-sm text-muted-foreground">채용공고 확인 중...</p>
      ) : state.status === "error" ? (
        <p className="text-sm text-muted-foreground">
          채용공고에 연결하지 못했습니다. 기업 기본정보는 정상 조회되었습니다.
        </p>
      ) : jobs.length ? (
        <ul className="divide-y divide-border">
          {jobs.map((posting) => {
            const starts = Date.parse(posting.startAt);
            const ends = Date.parse(posting.endAt);
            const upcoming = Number.isFinite(starts) && starts > now;
            const closed = !posting.isRolling && Number.isFinite(ends) && ends < now;
            const schedule = posting.isRolling
              ? "수시채용 · 원문에서 마감 확인"
              : Number.isFinite(ends)
                ? new Date(ends).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" }) + " 마감"
                : "마감일 확인 필요";
            return (
              <li key={posting.id} className="py-4">
                <div className="mb-2 flex flex-wrap gap-2 text-xs">
                  <span
                    className={`rounded px-2 py-0.5 ${closed ? "bg-muted text-muted-foreground" : "bg-accent text-primary"}`}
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
                  className="text-sm font-semibold hover:text-primary"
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
                    className="inline-flex items-center gap-1 text-primary"
                    href={`/jobs/view/?id=${encodeURIComponent(posting.id)}`}
                  >
                    요건·문항 확인 <ArrowRight className="size-3" />
                  </Link>
                  {!closed && posting.positions.length > 0 && (
                    <Link
                      className="text-primary underline underline-offset-2"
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
        <p className="text-sm text-muted-foreground">이 기업명과 일치하는 수집 공고가 없습니다.</p>
      )}
    </section>
  );
}
