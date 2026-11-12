"use client";

import Link from "next/link";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { ROUTES } from "@/constants/routes";
import { PageHead } from "@/components/layout/PageHead";
import { LoginGate } from "@/features/application-status/components/LoginGate";
import { FavoriteButton } from "@/features/favorites/FavoriteButton";
import { FavoritesNotice } from "@/features/favorites/FavoritesNotice";
import { useFavorites } from "@/features/favorites/FavoritesProvider";
import { formatDateTime } from "@/lib/date";

export function FavoritesView() {
  const state = useFavorites();
  if (state.authStatus === "guest")
    return <LoginGate title="담은 공고">로그인하면 저장한 공고를 볼 수 있어요.</LoginGate>;
  return (
    <section className="flex min-h-dvh min-w-0 flex-1 flex-col bg-white pb-4 text-[#1c1d22]">
      <PageHead title="담은 공고">
        <button
          className="text-[13px] text-[#5c5e68] hover:text-[#1c1d22] disabled:opacity-40"
          onClick={() => void state.refresh()}
          disabled={state.authStatus !== "authenticated"}
        >
          새로고침
        </button>
      </PageHead>
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-[15px] font-semibold">즐겨찾기한 공고</h2>
        <p className="mt-1 text-[13px] text-[#5c5e68]">
          즐겨찾기한 공고는 마감 3일 전에 알림으로 알려 드려요. 수시·마감 미정 공고는 알림이 없어요.
        </p>
      </div>
      <FavoritesNotice />
      {state.status === "ready" && !state.items.length && (
        <div className="grid min-h-[360px] place-items-center px-5 text-center text-[#5c5e68]">
          <div>
            <p>즐겨찾기한 공고가 없습니다.</p>
            <Link
              href={ROUTES.jobs}
              className="mt-3 inline-flex h-9 items-center rounded-md bg-[#1c1d22] px-3.5 text-[13px] font-semibold text-white hover:bg-[#33353d]"
            >
              채용공고 둘러보기
            </Link>
          </div>
        </div>
      )}
      <ul className="border-t border-[#ececea]">
        {state.items.map((item) => (
          <li
            key={item.postingId}
            className="flex items-center justify-between gap-3 border-b border-[#f0f0ee] px-5 py-3 hover:bg-[#f6f6f4]"
          >
            <CompanyLogo
              companyName={item.companyName}
              className="hidden size-9 shrink-0 sm:flex"
            />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] text-[#5c5e68]">{item.companyName}</p>
              {item.availability === "DELETED" ? (
                <p className="font-semibold text-[#8a8c95]">{item.title}</p>
              ) : (
                <Link
                  href={ROUTES.jobView(item.postingId)}
                  className="block truncate font-semibold text-[#1c1d22] hover:text-[#0e7596] focus-visible:outline-2 focus-visible:outline-[#1c1d22]"
                >
                  {item.title}
                </Link>
              )}
              <p className="mt-0.5 text-xs text-[#8a8c95] tabular-nums">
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
    </section>
  );
}
