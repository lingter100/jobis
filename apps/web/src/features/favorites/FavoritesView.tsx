"use client";

import Link from "next/link";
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
        <h1 className="text-2xl font-bold text-navy">즐겨찾기한 공고</h1>
        <button
          className="text-sm text-primary underline"
          onClick={() => void state.refresh()}
          disabled={state.authStatus !== "authenticated"}
        >
          새로고침
        </button>
      </div>
      {state.authStatus === "guest" ? (
        <div className="rounded-lg border border-[#ddd] p-8 text-center">
          <p>로그인하면 저장한 공고를 볼 수 있어요.</p>
          <Link href={ROUTES.auth} className="mt-3 inline-block text-primary underline">
            로그인
          </Link>
        </div>
      ) : (
        <>
          <FavoritesNotice />
          {state.status === "ready" && !state.items.length && (
            <div className="py-20 text-center text-[#777]">
              <p>즐겨찾기한 공고가 없습니다.</p>
              <Link href={ROUTES.jobs} className="mt-3 inline-block text-primary underline">
                채용공고 둘러보기
              </Link>
            </div>
          )}
          <ul className="space-y-3">
            {state.items.map((item) => (
              <li
                key={item.postingId}
                className="flex items-start justify-between gap-3 rounded-lg border border-[#ddd] bg-white p-5"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-[#777]">{item.companyName}</p>
                  {item.availability === "DELETED" ? (
                    <p className="mt-1 font-semibold text-[#777]">{item.title}</p>
                  ) : (
                    <Link
                      href={ROUTES.jobView(item.postingId)}
                      className="mt-1 block font-semibold text-navy hover:underline"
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
