import type { JobPosting, JobPosition } from "./types";

export type PostingMetadataPatch = Pick<JobPosting, "id" | "employmentTypes" | "logoUrl"> & {
  positions?: Array<Pick<JobPosition, "id" | "employmentType" | "employmentTypes">>;
};

/** 원문·지원 주소·문항은 유지하고 같은 공고/직무의 확인된 표시 정보만 보완한다. */
export function applyPostingMetadata(postings: JobPosting[], patches: PostingMetadataPatch[]) {
  const byId = new Map(patches.map((patch) => [patch.id, patch]));
  return postings.map((posting) => {
    const patch = byId.get(posting.id);
    if (!patch) return posting;
    const positions = new Map(patch.positions?.map((position) => [position.id, position]));
    return {
      ...posting,
      logoUrl: patch.logoUrl ?? posting.logoUrl,
      employmentTypes: patch.employmentTypes ?? posting.employmentTypes,
      positions: posting.positions.map((position) => {
        const extra = positions.get(position.id);
        return extra
          ? {
              ...position,
              employmentType: extra.employmentType ?? position.employmentType,
              employmentTypes: extra.employmentTypes ?? position.employmentTypes,
            }
          : position;
      }),
    };
  });
}
