import type { JobPosting } from "./types";

/** 서버가 갱신을 예약한 원문만 재조회한다. 완료·실패한 원문은 반복 요청하지 않는다. */
export function needsContentRefresh(posting: JobPosting): boolean {
  return posting.positions.some((position) =>
    ["queued", "running", "deferred"].includes(position.contentDelivery?.refreshState ?? ""),
  );
}

export const CONTENT_REFRESH_INTERVAL = 30000;
export const CONTENT_REFRESH_LIMIT = 3;
