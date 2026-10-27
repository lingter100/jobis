"use client";

import { useFavorites } from "@/features/favorites/FavoritesProvider";

/** 목록·상세·달력은 로그인 계정의 같은 중앙 저장값을 사용한다. */
export function useStarredPostings() {
  return useFavorites().ids;
}
