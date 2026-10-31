import { personalRequest } from "@/features/personal-api";

export type ProfileRow = {
  id: string;
  kind: string;
  title: string;
  values: Record<string, string>;
};
export type ApplicationProfile = {
  ownerId: string;
  revision: number;
  rows: ProfileRow[];
  updatedAt: string | null;
};
export type ProfileSection = {
  kind: string;
  label: string;
  maxRows: number;
  fields: { key: string; label: string; type: string; maxLength: number }[];
};
export type ProfileInput = { expectedOwnerId: string; revision: number; rows: ProfileRow[] };
export const applicationProfileApi = {
  schema: (signal: AbortSignal) =>
    personalRequest<ProfileSection[]>("/application-profile/schema", signal),
  get: (ownerId: string, signal: AbortSignal) =>
    personalRequest<ApplicationProfile>(
      `/application-profile?expectedOwnerId=${encodeURIComponent(ownerId)}`,
      signal,
    ),
  save: (input: ProfileInput, signal: AbortSignal) =>
    personalRequest<ApplicationProfile>("/application-profile", signal, "PUT", input),
};

export function profileFingerprint(rows: ProfileRow[]) {
  return JSON.stringify(
    rows.map((row) => [
      row.id,
      row.kind,
      row.title,
      Object.entries(row.values).sort(([a], [b]) => a.localeCompare(b)),
    ]),
  );
}
