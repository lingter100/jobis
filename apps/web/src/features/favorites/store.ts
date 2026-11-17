import type { FavoriteItem } from "./api";

type Api = {
  list: (signal: AbortSignal) => Promise<{ items: FavoriteItem[]; total: number }>;
  add: (id: string, signal: AbortSignal) => Promise<FavoriteItem>;
  remove: (id: string, signal: AbortSignal) => Promise<void>;
};
export type FavoriteState = {
  status: "loading" | "ready" | "error";
  items: FavoriteItem[];
  ids: Set<string>;
  pending: Set<string>;
  error: string;
};
export const EMPTY_FAVORITES: FavoriteState = {
  status: "loading",
  items: [],
  ids: new Set(),
  pending: new Set(),
  error: "",
};
const aliases = (item: FavoriteItem) => [item.postingId, ...(item.postingAliases ?? [])];
const favoriteIds = (items: FavoriteItem[]) => new Set(items.flatMap(aliases));

/** 인스턴스를 계정마다 따로 만들어 늦게 도착한 이전 계정 응답을 버린다. */
export function createFavoriteStore(api: Api) {
  let state = EMPTY_FAVORITES;
  let controller = new AbortController();
  let version = 0;
  let request = 0;
  const listeners = new Set<() => void>();
  const publish = (next: FavoriteState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const refresh = async () => {
    if (controller.signal.aborted) return;
    const currentRequest = ++request;
    const currentVersion = version;
    const signal = controller.signal;
    try {
      const result = await api.list(signal);
      if (signal.aborted || currentRequest !== request || currentVersion !== version) return;
      publish({
        ...state,
        items: result.items,
        ids: favoriteIds(result.items),
        status: "ready",
        error: "",
      });
    } catch (error) {
      if (signal.aborted || currentRequest !== request || currentVersion !== version) return;
      publish({
        ...state,
        ...((error as { status?: number })?.status === 401
          ? { items: [], ids: new Set<string>() }
          : {}),
        status: "error",
        error: error instanceof Error ? error.message : "관심 공고를 불러오지 못했습니다.",
      });
    }
  };
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start: () => {
      controller = new AbortController();
      void refresh();
      return () => {
        controller.abort();
        version++;
        request++;
      };
    },
    refresh,
    async toggle(id: string) {
      if (state.pending.has(id) || state.status !== "ready" || controller.signal.aborted) return;
      const signal = controller.signal;
      const saved = state.items.filter((item) => aliases(item).includes(id));
      const pendingIds = new Set([id, ...saved.flatMap(aliases)]);
      if ([...pendingIds].some((pendingId) => state.pending.has(pendingId))) return;
      version++;
      publish({ ...state, pending: new Set([...state.pending, ...pendingIds]), error: "" });
      try {
        if (saved.length) {
          // 수집 후 대표 ID가 달라져도 실제 저장된 원본 ID로 해제한다.
          for (const item of saved) {
            await api.remove(item.postingId, signal);
            if (signal.aborted) return;
          }
          const removedIds = new Set(saved.map((item) => item.postingId));
          const items = state.items.filter((item) => !removedIds.has(item.postingId));
          publish({ ...state, items, ids: favoriteIds(items) });
          if (saved.length > 1) {
            // 이전 중복 행을 모두 처리한 뒤 서버가 반환한 상태를 다시 사용한다.
            await refresh();
          }
        } else {
          const added = await api.add(id, signal);
          if (signal.aborted) return;
          const items = [
            added,
            ...state.items.filter((item) => item.postingId !== added.postingId),
          ];
          publish({ ...state, items, ids: favoriteIds(items) });
        }
      } catch (error) {
        if (signal.aborted) return;
        // 응답 실패는 실제 저장 실패와 같지 않다. 재조회 전에는 다음 토글을 막는다.
        publish({
          ...state,
          ...((error as { status?: number })?.status === 401
            ? { items: [], ids: new Set<string>() }
            : {}),
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "저장하지 못했습니다. 새로고침으로 상태를 확인해 주세요.",
        });
      } finally {
        if (!signal.aborted) {
          version++;
          const pending = new Set(state.pending);
          pendingIds.forEach((pendingId) => pending.delete(pendingId));
          publish({ ...state, pending });
        }
      }
    },
  };
}
