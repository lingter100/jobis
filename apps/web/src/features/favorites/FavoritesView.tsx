"use client";

import Link from "next/link";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { ROUTES } from "@/constants/routes";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { formatDateTime } from "@/lib/date";

export function FavoritesView() {
  const state = useFavorites();
  return (
    <section className="mx-auto w-full max-w-5xl px-4 py-8 md:py-12">
      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-navy">즐겨찾기한 공고</h1>
          <p className="mt-2 text-sm text-[#777]">
            즐겨찾기한 공고는 마감 3일 전에 알림으로 알려 드려요. 수시·마감 미정 공고는 알림이
            없어요.
          </p>
        </div>
        <button
          className="min-h-10 rounded-lg border border-[#d8e2eb] px-3 text-sm font-medium text-primary hover:bg-accent disabled:opacity-40"
          onClick={() => void state.refresh()}
          disabled={state.authStatus !== "authenticated"}
        >
          새로고침
        </button>
      </div>
      {state.authStatus === "guest" ? (
        <div className="rounded-xl border border-[#e1e7ed] bg-[#f8fafc] p-8 text-center">
          <p>로그인하면 저장한 공고를 볼 수 있어요.</p>
          <Link
            href={ROUTES.auth}
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white"
          >
            로그인
          </Link>
        </div>
      ) : (
        <>
          <FavoritesNotice />
          {state.status === "ready" && !state.items.length && (
            <div className="rounded-xl border border-dashed border-[#d8e2eb] bg-[#f8fafc] px-4 py-12 text-center text-[#667085]">
              <p>즐겨찾기한 공고가 없습니다.</p>
              <Link
                href={ROUTES.jobs}
                className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-5 text-sm font-semibold text-white"
              >
                채용공고 둘러보기
              </Link>
            </div>
          )}
          <ul className="space-y-3">
            {state.items.map((item) => (
              <li
                key={item.postingId}
                className="flex items-start justify-between gap-3 rounded-xl border border-[#e1e7ed] bg-white p-4 sm:p-5"
              >
                <CompanyLogo
                  companyName={item.companyName}
                  className="hidden size-12 shrink-0 sm:flex"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[#777]">{item.companyName}</p>
                  {item.availability === "DELETED" ? (
                    <p className="mt-1 font-semibold text-[#777]">{item.title}</p>
                  ) : (
                    <Link
                      href={ROUTES.jobView(item.postingId)}
                      className="mt-1 block text-base leading-6 font-semibold text-navy hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      {item.title}
                    </Link>
                  )}
                  <p className="mt-2 text-sm text-[#777]">
                    {item.availability === "DELETED"
                      ? "삭제되었거나 더 이상 제공하지 않는 공고입니다."
                      : item.availability === "UNAVAILABLE"
                        ? "현재 공고 정보를 확인하지 못했습니다. 저장된 정보를 표시합니다."
                        : item.deadlineAt
                          ? `마감: ${formatDateTime(item.deadlineAt)}`
                          : "마감일 미정·상시채용"}
                  </p>
                </div>
                <FavoriteButton postingId={item.postingId} compact />
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
