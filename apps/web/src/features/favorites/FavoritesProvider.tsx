"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

import { useAuth } from "@/features/auth/components/AuthProvider";
import { favoritesApi } from "@/features/favorites/api";
import { createFavoriteStore, EMPTY_FAVORITES } from "@/features/favorites/store";

type Store = ReturnType<typeof createFavoriteStore>;
const FavoritesContext = createContext<Store | null>(null);

export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const { user, status } = useAuth();
  const sessionKey = `${status}:${user?.id ?? "guest"}`;
  // 계정 캐시만 교체한다. 화면까지 다시 마운트하면 인증 확인 중 입력한 폼이 초기화된다.
  const { store } = useMemo(
    () => ({ sessionKey, store: createFavoriteStore(favoritesApi) }),
    [sessionKey],
  );
  useEffect(() => {
    if (status !== "authenticated") return;
    const stop = store.start();
    return stop;
  }, [status, store]);
  return <FavoritesContext.Provider value={store}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const store = useContext(FavoritesContext);
  if (!store) throw new Error("FavoritesProvider가 필요합니다.");
  const auth = useAuth();
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, () => EMPTY_FAVORITES);
  return {
    ...state,
    authStatus: auth.status,
    toggle: store.toggle,
    refresh: auth.status === "unavailable" ? auth.refresh : store.refresh,
  };
}
