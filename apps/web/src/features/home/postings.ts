import type { JobPosting } from "@/features/job-posting/types";

/** 홈에서는 유효한 접수기간의 미마감 공고만 실제 ID 그대로 사용한다. */
export function homePostings(items: JobPosting[], now: number) {
  const seen = new Set<string>();
  const available = items.filter((posting) => {
    const start = Date.parse(posting.startAt);
    const end = Date.parse(posting.endAt);
    if (!posting.id || seen.has(posting.id) || !Number.isFinite(start)) return false;
    if (!posting.isRolling && (!Number.isFinite(end) || end < now)) return false;
    seen.add(posting.id);
    return true;
  });
  const latest = [...available].sort(
    (a, b) => Date.parse(b.startAt) - Date.parse(a.startAt) || a.id.localeCompare(b.id),
  );
  const closing = available
    .filter((posting) => !posting.isRolling && Date.parse(posting.startAt) <= now)
    .sort((a, b) => Date.parse(a.endAt) - Date.parse(b.endAt) || a.id.localeCompare(b.id));
  return { available, latest: latest.slice(0, 12), closing: closing.slice(0, 8) };
}
