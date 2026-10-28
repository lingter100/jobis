import type { JobPosting, JobPosition } from "./types";

export type PostingMetadataPatch = Pick<JobPosting, "id" | "employmentTypes" | "logoUrl"> & {
  applyUrl?: string;
  positions?: Array<Pick<JobPosition, "id" | "employmentType" | "employmentTypes"> & { applyUrl?: string; applicationClosed?: boolean }>;
};

/** 중간 수집 페이지의 주소만 검증된 실제 지원처로 보완한다. */
function verifiedApplyUrl(current: string | undefined, next: string | undefined) {
  if (!current || !next) return current;
  const intermediary = /^https:\/\/(?:demoday\.co\.kr|www\.work24\.go\.kr|job\.alio\.go\.kr|www\.catch\.co\.kr)\//;
  const destination = /^https:\/\/(?:www\.wanted\.co\.kr\/wd\/[0-9]+|recruit\.kakaohealthcare\.com\/job_posting\/[A-Za-z0-9]+|ibk1\.incruit\.com\/hire\/viewhire\.asp\?projectid=[0-9]+|snubh\.recruiter\.co\.kr\/app\/jobnotice\/view\?systemKindCode=MRS2&jobnoticeSn=[0-9]+&entrySn=[0-9]+)$/;
  return intermediary.test(current) && destination.test(next) ? next : current;
}

/** 같은 공고·직무의 확인된 정보만 보완하고 원문·문항을 유지한다. */
export function applyPostingMetadata(postings: JobPosting[], patches: PostingMetadataPatch[]) {
  const byId = new Map(patches.map((patch) => [patch.id, patch]));
  return postings.map((posting) => {
    const patch = byId.get(posting.id);
    if (!patch) return posting;
    const positions = new Map(patch.positions?.map((position) => [position.id, position]));
    return {
      ...posting,
      applyUrl: verifiedApplyUrl(posting.applyUrl, patch.applyUrl) ?? posting.applyUrl,
      logoUrl: patch.logoUrl ?? posting.logoUrl,
      employmentTypes: patch.employmentTypes ?? posting.employmentTypes,
      positions: posting.positions.map((position) => {
        const extra = positions.get(position.id);
        return extra
          ? {
              ...position,
              applyUrl: verifiedApplyUrl(position.applyUrl, extra.applyUrl) ?? position.applyUrl,
              applicationClosed: extra.applicationClosed ?? position.applicationClosed,
              employmentType: extra.employmentType ?? position.employmentType,
              employmentTypes: extra.employmentTypes ?? position.employmentTypes,
            }
          : position;
      }),
    };
  });
}
