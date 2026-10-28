import { personalRequest } from "@/features/personal-api";

export type FavoriteItem = {
  postingId: string;
  postingAliases?: string[];
  title: string;
  companyName: string;
  deadlineAt: string | null;
  createdAt: string;
  availability: "AVAILABLE" | "DELETED" | "UNAVAILABLE";
};

export const favoritesApi = {
  list: (signal: AbortSignal) =>
    personalRequest<{ items: FavoriteItem[]; total: number }>("/favorites", signal),
  add: (id: string, signal: AbortSignal) =>
    personalRequest<FavoriteItem>(`/favorites/${encodeURIComponent(id)}`, signal, "PUT"),
  remove: (id: string, signal: AbortSignal) =>
    personalRequest<void>(`/favorites/${encodeURIComponent(id)}`, signal, "DELETE"),
};
