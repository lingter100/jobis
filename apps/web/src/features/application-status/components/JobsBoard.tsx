"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { PageHead, Ring } from "@/features/application-status/components/ApplicationBoard";
import {
  DEMO,
  DEMO_DEADLINES,
  DEMO_POSTINGS,
  DEMO_SAVED,
  demoHref,
} from "@/features/application-status/demo";
import { useApplicationStatus } from "@/features/application-status/status";
import { StartApplicationButton } from "@/features/application-status/components/StartApplicationButton";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { useJobPostings } from "@/features/job-posting/api";
import { PostingFilterMenu } from "@/features/job-posting/components/PostingFilterMenu";
import type { JobPosition } from "@/features/job-posting/types";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
import {
  parsePostingQuery,
  postingSearchHref,
  type PostingQuery,
} from "@/features/job-posting/query";
import {
  INITIAL_POSTING_FILTERS,
  POSTINGS_PER_PAGE,
  searchPostings,
} from "@/features/job-posting/search";
import type { JobPosting } from "@/features/job-posting/types";
import { RecruitCalendar } from "@/features/recruit-calendar/components/RecruitCalendar";
import { formatDday, formatShortDeadline } from "@/lib/date";
import { cn } from "@/lib/utils";

type Row = {
  id: string;
  title: string;
  company: string;
  field: string;
  dday: string;
  due: string;
  career: string;
  kind: string;
  positions: JobPosition[];
};

const NO_POSTINGS: JobPosting[] = [];

const toRow = (posting: JobPosting, now: Date): Row => ({
  id: posting.id,
  title: posting.title,
  company: posting.companyName,
  field: [posting.positions[0]?.category, posting.employmentTypes[0]].filter(Boolean).join(" "),
  dday: posting.isRolling ? "상시" : formatDday(posting.endAt, now),
  due: posting.isRolling ? "상시" : formatShortDeadline(posting.endAt),
  career: posting.employmentTypes.join(", ") || "공고에서 확인",
  kind: posting.companyType,
  positions: posting.positions,
});

const tab = "rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2]";
const tabOn = "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]";
const pick =
  "h-7 cursor-pointer rounded-[5px] bg-transparent pr-1 text-[13px] text-[#5c5e68] outline-none hover:bg-[#f4f4f2] focus-visible:outline-2";
const pageStep =
  "grid size-8 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22] disabled:text-[#c4c5cb] disabled:hover:bg-transparent";
const link =
  "font-semibold underline decoration-[#b5b6bb] underline-offset-[3px] hover:text-[#0e7596]";

/** 목록 · 추천 · 달력 전환 (시안 2~4번의 오른쪽 위 탭에 추천을 더했다) */
export function JobsTabs({ on }: { on: "목록" | "추천" | "달력" }) {
  const items = [
    ["목록", ROUTES.jobs],
    ["추천", ROUTES.recommend],
    ["달력", ROUTES.calendar],
  ] as const;
  return (
    <div className="inline-flex gap-0.5">
      {items.map(([label, href]) => (
        <Link key={label} href={href} className={cn(tab, label === on && tabOn)}>
          {label}
        </Link>
      ))}
    </div>
  );
}

/** 공고 목록과 담은 공고. 로그인하지 않은 시험 빌드에서는 예시 자료와 화면 안에서만 유지되는 담기를 쓴다. */
function useJobs() {
  const auth = useAuth();
  const postings = useJobPostings();
  const favorites = useFavorites();
  const demo = DEMO && auth.status !== "authenticated";
  const [local, setLocal] = useState<string[]>(DEMO_SAVED);

  const rows = useMemo<Row[]>(() => {
    if (postings.status !== "ready") return [];
    const now = new Date();
    return postings.data.items
      .filter((posting) => posting.isRolling || Date.parse(posting.endAt) > now.getTime())
      .sort(
        (a, b) =>
          (a.isRolling ? Infinity : Date.parse(a.endAt)) -
          (b.isRolling ? Infinity : Date.parse(b.endAt)),
      )
      .map((posting) => toRow(posting, now));
  }, [postings]);

  if (demo && postings.status !== "ready")
    return {
      state: "ready" as const,
      demo,
      sample: true,
      items: NO_POSTINGS,
      rows: DEMO_POSTINGS.map((p): Row => ({
        id: p.id,
        title: p.title,
        company: p.company,
        field: p.field,
        dday: p.dday,
        due: p.due,
        career: p.career,
        kind: p.place,
        positions: [],
      })),
      saved: (id: string) => local.includes(id),
      toggle: (id: string) =>
        setLocal((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])),
      message: "",
    };
  return {
    state: postings.status,
    demo,
    sample: false,
    // 검색·필터는 화면에 보이는 줄이 아니라 공고 원본으로 한다 (직무 이름·태그·기업 표기까지 본다).
    items: postings.status === "ready" ? postings.data.items : NO_POSTINGS,
    rows,
    saved: (id: string) => (demo ? local.includes(id) : favorites.ids.has(id)),
    toggle: (id: string) =>
      demo
        ? setLocal((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
        : void favorites.toggle(id),
    message: postings.status === "error" ? postings.message : "",
  };
}

/** 공고 담기: 목록 (시안 2번). 카드 대신 한 줄 목록, 주소 칸과 담기를 앞에 둔다. */
export function JobsBoard() {
  const jobs = useJobs();
  const router = useRouter();
  // 예시 공고에는 원문 화면이 없다.
  const open = (id: string) => !jobs.sample && router.push(ROUTES.jobView(id));
  const auth = useAuth();
  const [picked, setPicked] = useState("");
  // 검색어·필터·정렬·페이지는 주소가 원본이다. 공고를 보고 돌아오거나 새로 고쳐도 같은 목록이 나온다.
  // 홈 검색창(?q=)과 홈의 분야·정렬 링크(?category=, ?sort=)도 같은 주소로 들어온다.
  const queryString = useSearchParams().toString();
  const search = useMemo(() => parsePostingQuery(new URLSearchParams(queryString)), [queryString]);
  const sort = search.sort === "latest" ? "latest" : "deadline";
  // 조건을 바꿀 때는 이동 기록을 쌓지 않고, 페이지를 넘길 때만 쌓는다. 주소만 바꾸므로 화면을 다시 받지 않는다.
  const navigate = useCallback(
    (patch: Partial<PostingQuery>, push = false) => {
      const href = postingSearchHref({ ...search, ...patch });
      if (push) window.history.pushState(null, "", href);
      else window.history.replaceState(null, "", href);
    },
    [search],
  );

  // 검색 칸은 치는 대로 보이고, 주소에는 입력이 잠깐 멈췄을 때 싣는다.
  const [draft, setDraft] = useState(search.keyword);
  // 이 화면이 주소에 실은 검색어와, 뒤로 가기처럼 밖에서 바뀐 검색어를 가린다. 밖에서 바뀐 것만 칸에 다시 넣어
  // 주소 반영이 늦을 때 치고 있던 글자를 덮어쓰지 않는다.
  const [echo, setEcho] = useState<{ seen: string; sent: string[] }>({
    seen: search.keyword,
    sent: [],
  });
  if (echo.seen !== search.keyword) {
    const at = echo.sent.indexOf(search.keyword);
    setEcho({ seen: search.keyword, sent: at < 0 ? [] : echo.sent.slice(at + 1) });
    if (at < 0) setDraft(search.keyword);
  }
  useEffect(() => {
    const next = draft.trim().slice(0, 100);
    if (next === search.keyword) return;
    const timer = setTimeout(() => {
      setEcho((current) => ({ ...current, sent: [...current.sent, next] }));
      navigate({ keyword: next, page: 1 });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, search.keyword, navigate]);

  const matched = useMemo(() => {
    if (jobs.sample) return jobs.rows;
    const now = new Date();
    // 마감된 공고는 이 화면에서 늘 뺀다.
    return searchPostings(
      jobs.items,
      { ...search.filters, excludeClosed: true },
      search.keyword,
      sort,
      now.getTime(),
    ).map((posting) => toRow(posting, now));
  }, [jobs.sample, jobs.rows, jobs.items, search.filters, search.keyword, sort]);
  // 주소의 페이지가 결과보다 크면 마지막 페이지를 보여 준다. 공고를 받는 중에는 주소를 고치지 않는다.
  const pages = Math.max(1, Math.ceil(matched.length / POSTINGS_PER_PAGE));
  const page = Math.min(search.page, pages);
  const start = (page - 1) * POSTINGS_PER_PAGE;
  const filtered = matched.slice(start, start + POSTINGS_PER_PAGE);
  const firstPage = Math.max(1, Math.min(page - 2, pages - 4));
  const goToPage = (next: number) => {
    if (next === page) return;
    navigate({ page: next }, true);
    window.scrollTo({ top: 0 });
  };
  const setFilter = (patch: Partial<PostingQuery["filters"]>) =>
    navigate({ filters: { ...search.filters, ...patch }, page: 1 });
  const narrowed =
    Boolean(draft.trim()) ||
    search.filters.categories.length > 0 ||
    search.filters.companyTypes.length > 0 ||
    search.filters.employmentTypes.length > 0;
  const selected = filtered.find((row) => row.id === picked) ?? filtered[0];
  const savedRows = jobs.rows.filter((row) => jobs.saved(row.id));
  const canSave = jobs.demo || auth.status === "authenticated";
  const columns =
    "grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_130px_64px_58px] items-center gap-2.5";

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0 border-[#ececea] pb-4 lg:border-r">
        <PageHead title="공고 담기">
          <JobsTabs on="목록" />
        </PageHead>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-3.5 pb-1 text-[13px] text-[#5c5e68]">
          {!jobs.sample && (
            <>
              <input
                type="search"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                maxLength={100}
                aria-label="공고 제목이나 회사 검색"
                placeholder="공고 제목이나 회사 검색"
                className="h-[30px] w-[200px] rounded-md border border-[#d8d8d4] px-2.5 text-[13px] text-[#1c1d22] outline-none focus:border-[#1c1d22]"
              />
              <PostingFilterMenu
                label="직무"
                options={JOB_CATEGORIES}
                selected={search.filters.categories}
                onChange={(categories) => setFilter({ categories })}
              />
              <PostingFilterMenu
                label="기업 형태"
                options={COMPANY_TYPES}
                selected={search.filters.companyTypes}
                onChange={(companyTypes) => setFilter({ companyTypes })}
              />
              <PostingFilterMenu
                label="고용 형태"
                options={EMPLOYMENT_TYPES}
                selected={search.filters.employmentTypes}
                onChange={(employmentTypes) => setFilter({ employmentTypes })}
              />
              <select
                aria-label="정렬"
                value={sort}
                onChange={(event) =>
                  navigate({ sort: event.target.value as "deadline" | "latest", page: 1 })
                }
                className={pick}
              >
                <option value="deadline">마감 가까운 순</option>
                <option value="latest">최신 순</option>
              </select>
              {narrowed && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft("");
                    navigate({ keyword: "", filters: INITIAL_POSTING_FILTERS, page: 1 });
                  }}
                  className="h-7 rounded-[5px] px-1.5 text-[13px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
                >
                  조건 초기화
                </button>
              )}
            </>
          )}
          <span className="ml-auto tabular-nums">{matched.length.toLocaleString()}건</span>
        </div>
        <div className="px-5">
          <div
            className={cn(
              columns,
              "h-[34px] border-b border-[#ececea] text-[12.5px] font-medium text-[#5c5e68]",
            )}
          >
            <span>공고</span>
            <span>회사</span>
            <span>분야</span>
            <span>마감</span>
            <span />
          </div>
          {jobs.state === "loading" && (
            <p role="status" className="py-10 text-center text-[#6a6c76]">
              공고를 불러오고 있습니다.
            </p>
          )}
          {jobs.state === "error" && (
            <p role="alert" className="py-10 text-center text-[#6a6c76]">
              {jobs.message}
            </p>
          )}
          {filtered.map((row) => (
            <div
              key={row.id}
              className={cn(
                columns,
                "-mx-5 min-h-[42px] cursor-pointer border-b border-[#f3f3f1] px-5 hover:bg-[#f8f8f6]",
                row.id === selected?.id && "bg-[#f1f1ee] hover:bg-[#f1f1ee]",
              )}
              onClick={() => setPicked(row.id)}
              onDoubleClick={() => open(row.id)}
              title={jobs.sample ? undefined : "두 번 누르면 공고를 엽니다"}
            >
              <button
                type="button"
                className="truncate text-left font-semibold"
                onClick={() => setPicked(row.id)}
              >
                {row.title}
              </button>
              <span className="truncate">{row.company}</span>
              <span className="truncate">{row.field}</span>
              <span className="tabular-nums">{row.dday}</span>
              {jobs.saved(row.id) ? (
                <span className="font-semibold text-[#1c7a6a]">담음</span>
              ) : canSave ? (
                <button
                  type="button"
                  className={cn(link, "text-left")}
                  onClick={(event) => (event.stopPropagation(), jobs.toggle(row.id))}
                >
                  담기
                </button>
              ) : (
                <Link href={ROUTES.auth} className={link}>
                  담기
                </Link>
              )}
            </div>
          ))}
          {jobs.state === "ready" && filtered.length === 0 && (
            <p className="py-10 text-center text-[#6a6c76]">조건에 맞는 공고가 없습니다.</p>
          )}
          {filtered.length > 0 && (
            <p className="pt-4 text-center text-[12.5px] text-[#8a8c95] tabular-nums">
              {(start + 1).toLocaleString()}–{(start + filtered.length).toLocaleString()} /{" "}
              {matched.length.toLocaleString()}건
            </p>
          )}
          {pages > 1 && (
            <nav
              aria-label="공고 목록 페이지"
              className="mt-2 flex items-center justify-center gap-1"
            >
              <button
                type="button"
                aria-label="첫 페이지"
                disabled={page === 1}
                onClick={() => goToPage(1)}
                className={pageStep}
              >
                <ChevronsLeft aria-hidden className="size-4" />
              </button>
              <button
                type="button"
                aria-label="이전 페이지"
                disabled={page === 1}
                onClick={() => goToPage(page - 1)}
                className={pageStep}
              >
                <ChevronLeft aria-hidden className="size-4" />
              </button>
              {Array.from({ length: Math.min(5, pages) }, (_, index) => firstPage + index).map(
                (number) => (
                  <button
                    key={number}
                    type="button"
                    aria-label={`${number}페이지`}
                    aria-current={number === page ? "page" : undefined}
                    onClick={() => goToPage(number)}
                    className={cn(
                      "h-8 min-w-8 rounded-[5px] px-1.5 text-[13px] text-[#5c5e68] tabular-nums hover:bg-[#f4f4f2]",
                      number === page &&
                        "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]",
                    )}
                  >
                    {number}
                  </button>
                ),
              )}
              <button
                type="button"
                aria-label="다음 페이지"
                disabled={page === pages}
                onClick={() => goToPage(page + 1)}
                className={pageStep}
              >
                <ChevronRight aria-hidden className="size-4" />
              </button>
              <button
                type="button"
                aria-label="마지막 페이지"
                disabled={page === pages}
                onClick={() => goToPage(pages)}
                className={pageStep}
              >
                <ChevronsRight aria-hidden className="size-4" />
              </button>
            </nav>
          )}
        </div>
      </section>
      <aside className="flex min-h-0 flex-col p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-auto">
        {selected ? (
          <>
            <h2 className="text-[19px] leading-[1.3] font-[650] tracking-[-0.01em]">
              {selected.title}
            </h2>
            <p className="mb-3.5 text-[#5c5e68]">{selected.company}</p>
            <dl className="mb-1.5 grid grid-cols-[96px_1fr] gap-y-1.5">
              <dt className="text-[#5c5e68]">마감</dt>
              <dd>{selected.dday === "상시" ? "상시" : `${selected.dday}, ${selected.due}`}</dd>
              <dt className="text-[#5c5e68]">고용 형태</dt>
              <dd>{selected.career}</dd>
              <dt className="text-[#5c5e68]">{jobs.sample ? "근무지" : "기업 형태"}</dt>
              <dd>{selected.kind}</dd>
            </dl>
            {canSave ? (
              <button
                type="button"
                onClick={() => jobs.toggle(selected.id)}
                className={cn(
                  "mt-4 inline-flex h-9 w-full items-center justify-center rounded-md border font-semibold",
                  jobs.saved(selected.id)
                    ? "border-[#d8d8d4] bg-white hover:bg-[#f6f6f4]"
                    : "border-[#1c1d22] bg-[#1c1d22] text-white hover:bg-[#33353d]",
                )}
              >
                {jobs.saved(selected.id) ? "담기 해제" : "담기"}
              </button>
            ) : (
              <Link
                href={ROUTES.auth}
                className="mt-4 inline-flex h-9 w-full items-center justify-center rounded-md bg-[#1c1d22] font-semibold text-white"
              >
                로그인하고 담기
              </Link>
            )}
            {!jobs.sample && (
              <StartApplicationButton
                postingId={selected.id}
                positions={selected.positions ?? []}
                className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-md border border-[#d8d8d4] font-semibold hover:bg-[#f6f6f4]"
              />
            )}
            {!jobs.sample && (
              <Link
                href={ROUTES.jobView(selected.id)}
                className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-md font-medium text-[#3c3e47] hover:bg-[#f6f6f4]"
              >
                공고 원문 보기
              </Link>
            )}
          </>
        ) : (
          <p className="text-[#5c5e68]">목록에서 공고를 고르면 여기에 보입니다.</p>
        )}
        <div className="min-h-5 flex-1" />
        <h3 className="mb-1 text-[13px] font-semibold text-[#5c5e68]">
          관심 공고 {savedRows.length}건
        </h3>
        {savedRows.slice(0, 5).map((row) => (
          <div
            key={row.id}
            className="grid min-h-[38px] grid-cols-[18px_1fr_auto] items-center gap-2 border-t border-[#f0f0ee]"
          >
            <Ring kind="idle" />
            <span className="truncate">{row.company}</span>
            <small className="text-[13px] text-[#5c5e68]">{row.dday}</small>
          </div>
        ))}
        <Link
          href={jobs.demo ? demoHref("apply-ready") : ROUTES.today}
          className="mt-2 inline-flex h-9 w-full items-center justify-center rounded-md border border-[#d8d8d4] bg-white font-semibold hover:bg-[#f6f6f4]"
        >
          자동 입력 준비
        </Link>
      </aside>
    </div>
  );
}

/** 공고 담기: 달력 (시안 4번). 공고 전체가 아니라 담은 공고의 마감일만 보여 준다. */
export function JobsCalendar() {
  const [all, setAll] = useState(false);
  const status = useApplicationStatus();
  const auth = useAuth();
  const favorites = useFavorites();
  const demo = DEMO && auth.status !== "authenticated";
  // 담은 공고는 계정에 저장된다. 로그인하지 않은 사용자에게는 전체 공고만 보여 주고 탭도 감춘다.
  const guest = auth.status === "guest" && !demo;
  const today = demo ? new Date(2026, 10, 11) : new Date();
  // 이번 달에서 몇 달 떨어진 달을 보는지. 다음 달 이후에 마감하는 관심 공고도 달력에서 볼 수 있게 한다.
  const [shift, setShift] = useState(0);
  const shown = new Date(today.getFullYear(), today.getMonth() + shift, 1);
  const year = shown.getFullYear(),
    month = shown.getMonth();
  const marks = new Map<
    number,
    { ring: "warn" | "run" | "done" | "idle"; company: string; postingId?: string }[]
  >();
  if (demo) Object.entries(DEMO_DEADLINES).forEach(([day, mark]) => marks.set(Number(day), [mark]));
  else {
    const rings = new Map(
      status.status === "ready" ? status.rows.map((row) => [row.postingId, row.ring]) : [],
    );
    favorites.items.forEach((item) => {
      if (!item.deadlineAt) return;
      const date = new Date(item.deadlineAt);
      if (date.getFullYear() !== year || date.getMonth() !== month) return;
      marks.set(date.getDate(), [
        ...(marks.get(date.getDate()) ?? []),
        {
          ring: rings.get(item.postingId) ?? "idle",
          company: item.companyName,
          postingId: item.postingId,
        },
      ]);
    });
  }
  const first = new Date(year, month, 1).getDay(),
    days = new Date(year, month + 1, 0).getDate();
  const cells = Array.from(
    { length: Math.ceil((first + days) / 7) * 7 },
    (_, index) => index - first + 1,
  );
  const week =
    status.status === "ready"
      ? status.rows
          .filter((row) => row.dday && row.dday !== "상시" && row.dday !== "마감")
          .slice(0, 6)
      : [];

  if (all || guest)
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHead title="전체 공고 달력">
          {!guest && (
            <div className="inline-flex gap-0.5" role="tablist" aria-label="달력에 보일 공고">
              {(["관심 공고", "전체 공고"] as const).map((label, index) => (
                <button
                  type="button"
                  role="tab"
                  key={label}
                  aria-selected={all === (index === 1)}
                  onClick={() => setAll(index === 1)}
                  className={cn(tab, all === (index === 1) && tabOn)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <JobsTabs on="달력" />
        </PageHead>
        <RecruitCalendar bare />
      </div>
    );
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0 border-[#ececea] lg:border-r">
        <PageHead title={`${year}년 ${month + 1}월`}>
          <div className="inline-flex items-center gap-0.5">
            <button
              type="button"
              aria-label="이전 달"
              onClick={() => setShift((value) => value - 1)}
              className="grid size-7 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#f1f1ee] hover:text-[#1c1d22]"
            >
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              disabled={shift === 0}
              onClick={() => setShift(0)}
              className="h-7 rounded-[5px] px-2 text-[13px] text-[#5c5e68] hover:bg-[#f1f1ee] hover:text-[#1c1d22] disabled:text-[#c4c5cb] disabled:hover:bg-transparent"
            >
              오늘
            </button>
            <button
              type="button"
              aria-label="다음 달"
              onClick={() => setShift((value) => value + 1)}
              className="grid size-7 place-items-center rounded-[5px] text-[#5c5e68] hover:bg-[#f1f1ee] hover:text-[#1c1d22]"
            >
              <ChevronRight aria-hidden className="size-4" />
            </button>
          </div>
          <div className="inline-flex gap-0.5" role="tablist" aria-label="달력에 보일 공고">
            {(["관심 공고", "전체 공고"] as const).map((label, index) => (
              <button
                type="button"
                role="tab"
                key={label}
                aria-selected={all === (index === 1)}
                onClick={() => setAll(index === 1)}
                className={cn(tab, all === (index === 1) && tabOn)}
              >
                {label}
              </button>
            ))}
          </div>
          <JobsTabs on="달력" />
        </PageHead>
        <div className="grid grid-cols-7">
          {["일", "월", "화", "수", "목", "금", "토"].map((day) => (
            <div
              key={day}
              className="border-b border-[#ececea] px-2.5 py-[7px] text-[12.5px] text-[#5c5e68]"
            >
              {day}
            </div>
          ))}
          {cells.map((day, index) => (
            <div
              key={index}
              className="h-[104px] border-r border-b border-[#f0f0ee] px-2.5 py-1.5 tabular-nums"
            >
              {day >= 1 && day <= days && (
                <>
                  <span
                    className={cn(
                      shift === 0 &&
                        day === today.getDate() &&
                        "rounded bg-[#1c1d22] px-1.5 py-px text-white",
                    )}
                  >
                    {day}
                  </span>
                  {(marks.get(day) ?? []).slice(0, 3).map((mark, i) => {
                    const entry = (
                      <>
                        <Ring kind={mark.ring} className="size-2.5" />
                        <span className="truncate">{mark.company}</span>
                      </>
                    );
                    const line =
                      "mt-[5px] flex items-center gap-[5px] text-[12.5px] font-semibold whitespace-nowrap";
                    // 날짜 칸에서 바로 공고로 갈 수 있게 한다. 예시 자료에는 공고 번호가 없다.
                    return mark.postingId ? (
                      <Link
                        key={i}
                        href={ROUTES.jobView(mark.postingId)}
                        className={cn(line, "hover:underline")}
                      >
                        {entry}
                      </Link>
                    ) : (
                      <span key={i} className={line}>
                        {entry}
                      </span>
                    );
                  })}
                </>
              )}
            </div>
          ))}
        </div>
      </section>
      <aside className="flex min-h-0 flex-col p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-auto">
        <h2 className="text-[19px] leading-[1.3] font-[650] tracking-[-0.01em]">다가오는 마감</h2>
        <p className="mb-3.5 text-[#5c5e68]">관심 공고만 보입니다</p>
        {week.map((row) => (
          <Link
            key={row.key}
            href={ROUTES.today}
            className="grid min-h-[38px] grid-cols-[18px_1fr_auto] items-center gap-2 border-t border-[#f0f0ee] hover:bg-[#f8f8f6]"
          >
            <Ring kind={row.ring} />
            <span className="truncate">
              {row.company} {row.job}
            </span>
            <small className="text-[13px] text-[#5c5e68]">{row.dday}</small>
          </Link>
        ))}
        {week.length === 0 && (
          <p className="border-t border-[#f0f0ee] pt-3 text-[#5c5e68]">
            {status.status === "guest"
              ? "로그인하면 관심 공고의 마감일이 보입니다."
              : "마감이 다가오는 관심 공고가 없습니다."}
          </p>
        )}
        <Link
          href={ROUTES.jobs}
          className="mt-4 inline-flex h-9 w-full items-center justify-center rounded-md border border-[#d8d8d4] bg-white font-semibold hover:bg-[#f6f6f4]"
        >
          공고 더 담기
        </Link>
      </aside>
    </div>
  );
}
