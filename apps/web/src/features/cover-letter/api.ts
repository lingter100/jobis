import { personalRequest } from "@/features/personal-api";
import type { CoverLetterItem } from "./types";

export type StoredDraft = {
  id: string;
  ownerId: string;
  revision: number;
  title: string;
  jobPostingId: string | null;
  positionId: string | null;
  items: CoverLetterItem[];
  createdAt: string;
  updatedAt: string;
};
export type DraftSummary = Omit<StoredDraft, "items"> & { itemCount: number };
export type DraftContent = Pick<
  StoredDraft,
  "id" | "title" | "jobPostingId" | "positionId" | "items"
>;
export type DraftInput = DraftContent & { expectedOwnerId: string; revision: number };
export const coverLetterApi = {
  list: (signal: AbortSignal) => personalRequest<DraftSummary[]>("/cover-letters", signal),
  get: (id: string, signal: AbortSignal) =>
    personalRequest<StoredDraft>(`/cover-letters/${encodeURIComponent(id)}`, signal),
  save: (data: DraftInput, exists: boolean, signal: AbortSignal) =>
    personalRequest<StoredDraft>(
      exists ? `/cover-letters/${encodeURIComponent(data.id)}` : "/cover-letters",
      signal,
      exists ? "PATCH" : "POST",
      data,
    ),
  /** 목록에서 본 저장 버전과 소유자가 그대로일 때만 지운다. 그사이 고쳤으면 서버가 거절한다. */
  remove: (id: string, revision: number, ownerId: string, signal: AbortSignal) =>
    personalRequest<void>(
      `/cover-letters/${encodeURIComponent(id)}?revision=${revision}&expectedOwnerId=${encodeURIComponent(ownerId)}`,
      signal,
      "DELETE",
    ),
};
