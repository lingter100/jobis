"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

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
import type { JobPosition } from "@/features/job-posting/types";
import { COMPANY_TYPES, EMPLOYMENT_TYPES, JOB_CATEGORIES } from "@/features/job-posting/constants";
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
  /** 필터·정렬용. 예시 공고에는 없다. */
  categories?: string[];
  types?: string[];
  startAt?: number;
  positions?: JobPosition[];
};

const tab = "rounded-[5px] px-2.5 py-1 text-[13px] font-medium text-[#5c5e68] hover:bg-[#f4f4f2]";
const tabOn = "bg-[#ececea] font-semibold text-[#1c1d22] hover:bg-[#ececea]";
const pick =
  "h-7 cursor-pointer rounded-[5px] bg-transparent pr-1 text-[13px] text-[#5c5e68] outline-none hover:bg-[#f4f4f2] focus-visible:outline-2";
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
      .map((posting) => ({
        id: posting.id,
        title: posting.title,
        company: posting.companyName,
        field: [posting.positions[0]?.category, posting.employmentTypes[0]]
          .filter(Boolean)
          .join(" "),
        dday: posting.isRolling ? "상시" : formatDday(posting.endAt, now),
        due: posting.isRolling ? "상시" : formatShortDeadline(posting.endAt),
        career: posting.employmentTypes.join(", ") || "공고에서 확인",
        kind: posting.companyType,
        categories: posting.positions.map((position) => position.category),
        types: posting.employmentTypes,
        startAt: Date.parse(posting.startAt),
        positions: posting.positions,
      }));
  }, [postings]);

  if (demo && postings.status !== "ready")
    return {
      state: "ready" as const,
      demo,
      sample: true,
      rows: DEMO_POSTINGS.map((p): Row => ({
        id: p.id,
        title: p.title,
        company: p.company,
        field: p.field,
        dday: p.dday,
        due: p.due,
        career: p.career,
        kind: p.place,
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
  // 홈 검색창(?q=)과 홈의 분야·마감 링크(?category=, ?sort=)로 들어온 조건을 처음 값으로 쓴다.
  const params = useSearchParams();
  const [category, setCategory] = useState(() => {
    const wanted = params.get("category") ?? "";
    return (JOB_CATEGORIES as readonly string[]).includes(wanted) ? wanted : "";
  });
  const [kind, setKind] = useState("");
  const [type, setType] = useState("");
  const [sort, setSort] = useState<"deadline" | "latest">(() =>
    params.get("sort") === "latest" ? "latest" : "deadline",
  );
  const [keyword, setKeyword] = useState(() => params.get("q")?.trim() ?? "");
  const matched = useMemo(() => {
    const words = keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = jobs.rows.filter(
      (row) =>
        // 띄어 쓴 낱말이 공고 제목이나 회사 이름에 모두 들어 있는 공고만 남긴다.
        words.every((word) => `${row.title} ${row.company}`.toLowerCase().includes(word)) &&
        (!category || row.categories?.includes(category)) &&
        (!kind || row.kind === kind) &&
        (!type || row.types?.includes(type)),
    );
    // 목록은 마감 가까운 순으로 온다. 최신 순은 접수 시작이 늦은 공고부터 보여 준다.
    return sort === "latest" ? [...rows].sort((a, b) => (b.startAt ?? 0) - (a.startAt ?? 0)) : rows;
  }, [jobs.rows, keyword, category, kind, type, sort]);
  const filtered = matched.slice(0, 120);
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
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                aria-label="공고 제목이나 회사 검색"
                placeholder="공고 제목이나 회사 검색"
                className="h-[30px] w-[200px] rounded-md border border-[#d8d8d4] px-2.5 text-[13px] text-[#1c1d22] outline-none focus:border-[#1c1d22]"
              />
              <select
                aria-label="직무"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className={cn(pick, category && "font-semibold text-[#1c1d22]")}
              >
                <option value="">직무 전체</option>
                {JOB_CATEGORIES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                aria-label="기업 형태"
                value={kind}
                onChange={(event) => setKind(event.target.value)}
                className={cn(pick, kind && "font-semibold text-[#1c1d22]")}
              >
                <option value="">기업 형태 전체</option>
                {COMPANY_TYPES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                aria-label="고용 형태"
                value={type}
                onChange={(event) => setType(event.target.value)}
                className={cn(pick, type && "font-semibold text-[#1c1d22]")}
              >
                <option value="">고용 형태 전체</option>
                {EMPLOYMENT_TYPES.map((item) => (
                  <option key={item}>{item}</option>
                ))}
              </select>
              <select
                aria-label="정렬"
                value={sort}
                onChange={(event) => setSort(event.target.value as "deadline" | "latest")}
                className={cn(pick, false && "font-semibold text-[#1c1d22]")}
              >
                <option value="deadline">마감 가까운 순</option>
                <option value="latest">최신 순</option>
              </select>
            </>
          )}
          <span className="ml-auto tabular-nums">
            {matched.length.toLocaleString()}건
            {matched.length > filtered.length && ` 중 ${filtered.length}건 표시`}
          </span>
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
                {jobs.saved(selected.id) ? "담기 취소" : "담기"}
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
          담은 공고 {savedRows.length}건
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
  const today = demo ? new Date(2026, 10, 11) : new Date();
  const year = today.getFullYear(),
    month = today.getMonth();
  const marks = new Map<number, { ring: "warn" | "run" | "done" | "idle"; company: string }[]>();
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
        { ring: rings.get(item.postingId) ?? "idle", company: item.companyName },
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

  if (all)
    return (
      <div className="flex min-w-0 flex-1 flex-col">
        <PageHead title="전체 공고 달력">
          <div className="inline-flex gap-0.5" role="tablist" aria-label="달력에 보일 공고">
            {(["담은 공고", "전체 공고"] as const).map((label, index) => (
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
        <RecruitCalendar bare />
      </div>
    );
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="min-w-0 border-[#ececea] lg:border-r">
        <PageHead title={`${year}년 ${month + 1}월`}>
          <div className="inline-flex gap-0.5" role="tablist" aria-label="달력에 보일 공고">
            {(["담은 공고", "전체 공고"] as const).map((label, index) => (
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
                      day === today.getDate() && "rounded bg-[#1c1d22] px-1.5 py-px text-white",
                    )}
                  >
                    {day}
                  </span>
                  {(marks.get(day) ?? []).slice(0, 3).map((mark, i) => (
                    <span
                      key={i}
                      className="mt-[5px] flex items-center gap-[5px] text-[12.5px] font-semibold whitespace-nowrap"
                    >
                      <Ring kind={mark.ring} className="size-2.5" />
                      <span className="truncate">{mark.company}</span>
                    </span>
                  ))}
                </>
              )}
            </div>
          ))}
        </div>
      </section>
      <aside className="flex min-h-0 flex-col p-[22px] lg:sticky lg:top-0 lg:h-dvh lg:self-start lg:overflow-auto">
        <h2 className="text-[19px] leading-[1.3] font-[650] tracking-[-0.01em]">다가오는 마감</h2>
        <p className="mb-3.5 text-[#5c5e68]">담은 공고만 보입니다</p>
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
              ? "로그인하면 담은 공고의 마감일이 보입니다."
              : "마감이 다가오는 담은 공고가 없습니다."}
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
