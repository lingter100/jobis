"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, BriefcaseBusiness } from "lucide-react";
import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { useJobPostings } from "@/features/job-posting/api";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { formatDday, formatDateTime } from "@/lib/date";
import { homePostings } from "../postings";

const views = [
  { id: "latest", label: "최신 공고" },
  { id: "closing", label: "마감 임박" },
  { id: "junior", label: "신입·인턴" },
] as const;

export function HomePostings() {
  const state = useJobPostings();
  const [view, setView] = useState<(typeof views)[number]["id"]>("latest");
  const [category, setCategory] = useState("");
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const source = state.status === "ready" ? state.data.items : [];
  const filtered = source.filter((posting) =>
    view === "junior" || category
      ? posting.positions.some(
          (position) =>
            (!category || position.category === category) &&
            (view !== "junior" ||
              (position.employmentTypes ?? [position.employmentType]).some(
                (type) => type === "신입" || type === "인턴",
              )),
        )
      : true,
  );
  const { latest, closing } = homePostings(filtered, now);
  const items = (view === "closing" ? closing : latest).slice(0, 4);

  return (
    <section
      aria-labelledby="home-postings-heading"
      className="rounded-2xl bg-[#f5f7fc] p-4 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2
            id="home-postings-heading"
            className="text-xl font-bold tracking-tight text-[#172036] md:text-2xl"
          >
            지금 살펴볼 채용공고
          </h2>
          <p className="mt-1 text-sm text-[#64748b]">
            관심 있는 공고를 저장하고 지원을 준비하세요.
          </p>
        </div>
        <Link
          href={ROUTES.jobs}
          className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-[#4355c5] hover:underline"
        >
          전체 공고 보기 <ArrowRight aria-hidden className="size-4" />
        </Link>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 border-b border-[#e1e7f0]">
        <div role="group" aria-label="공고 보기 방식" className="flex flex-wrap">
          {views.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`min-h-11 border-b-2 px-3 text-sm font-medium ${view === id ? "border-[#4355e9] text-[#4355c5]" : "border-transparent text-[#64748b] hover:text-[#4355c5]"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          aria-label="직무 필터"
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          className="mb-1 min-h-9 max-w-full rounded-lg border border-[#d8e2eb] bg-white px-3 text-sm text-[#475467]"
        >
          <option value="">직무 전체</option>
          {JOB_CATEGORIES.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      {state.status === "loading" ? (
        <p role="status" className="py-10 text-center text-sm text-[#64748b]">
          채용공고를 불러오는 중입니다…
        </p>
      ) : state.status === "error" ? (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-[#e1e7f0] bg-white p-5 text-sm text-[#64748b]"
        >
          {state.message}
        </p>
      ) : items.length === 0 ? (
        <p role="status" className="py-10 text-center text-sm text-[#64748b]">
          조건에 맞는 공고가 없습니다.
        </p>
      ) : (
        <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {items.map((posting) => {
            const deadline = posting.isRolling
              ? "수시채용"
              : formatDday(posting.endAt, new Date(now));
            const urgent = deadline === "D-day" || /^D-[1-3]$/.test(deadline);
            return (
              <li
                key={posting.id}
                className="flex min-w-0 flex-col rounded-xl border border-[#e1e7f0] bg-white p-4 hover:border-[#aebbef]"
              >
                <div className="flex items-center gap-2">
                  <CompanyLogo
                    companyName={posting.companyName}
                    logoUrl={posting.logoUrl}
                    className="size-9 shrink-0"
                  />
                  <p
                    className="min-w-0 flex-1 truncate text-xs font-medium text-[#526273]"
                    title={posting.companyName}
                  >
                    {posting.companyName}
                  </p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${urgent ? "bg-orange-50 text-orange-700" : "bg-[#edf2ff] text-[#4355c5]"}`}
                  >
                    {Date.parse(posting.startAt) > now ? "접수 예정" : deadline}
                  </span>
                  <FavoriteButton
                    postingId={posting.id}
                    compact
                    className="shrink-0 border-transparent"
                  />
                </div>
                <h3 className="mt-2 line-clamp-2 min-h-12 text-sm leading-6 font-bold break-keep text-[#172036]">
                  <Link href={ROUTES.jobView(posting.id)} className="hover:text-[#4355c5]">
                    {posting.title}
                  </Link>
                </h3>
                {posting.employmentTypes.length > 0 && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-[#64748b]">
                    <BriefcaseBusiness aria-hidden className="mt-0.5 size-4 shrink-0" />
                    {posting.employmentTypes.join(" · ")}
                  </p>
                )}
                <div className="mt-auto pt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#edf1f7] pt-2 text-xs">
                    <span className="text-[#64748b]">
                      {posting.isRolling
                        ? "채용 시 마감"
                        : formatDateTime(posting.endAt).replace(/ \d{2}:\d{2}$/, "") + " 마감"}
                    </span>
                    <Link
                      href={ROUTES.jobView(posting.id)}
                      aria-label={`${posting.title} 공고 보기`}
                      className="inline-flex items-center gap-1 font-semibold text-[#4355c5] hover:underline"
                    >
                      공고 보기 <ArrowRight aria-hidden className="size-3.5" />
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
