import type { CommunityPostSort } from "@/features/community/types";

export const COMMUNITY_SORT_OPTIONS: { value: CommunityPostSort; label: string }[] = [
  { value: "POPULAR", label: "인기순" },
  { value: "VIEWS", label: "조회순" },
  { value: "COMMENTS", label: "댓글순" },
  { value: "LATEST", label: "최신순" },
];

export const COMMUNITY_DEFAULT_SORT: CommunityPostSort = "POPULAR";

export const COMMUNITY_FEED_PAGE_SIZE = 20;

/** 입력 기준: 요구사항 5.14.1절. 서버도 같은 기준으로 다시 검사한다. */
export const COMMUNITY_LIMITS = {
  titleMax: 100,
  bodyMax: 5000,
  pollOptionMin: 2,
  pollOptionMax: 5,
  pollOptionLabelMax: 100,
  commentMax: 1000,
  topicNameMax: 30,
} as const;

export const COMMUNITY_COMMENT_PAGE_SIZE = 20;

/** 글 검색어 길이 (S15P31B103-288). 서버도 같은 기준으로 다시 검사한다. */
export const COMMUNITY_SEARCH_MIN_LENGTH = 2;
export const COMMUNITY_SEARCH_MAX_LENGTH = 50;

/** 서버와 같게 앞뒤 공백을 지우고 연속 공백을 한 칸으로 정리한다. */
export function cleanSearchQuery(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

/** 주소의 검색어(?q=)가 검색 가능한 길이일 때만 정리한 값을, 아니면 빈 문자열을 준다. */
export function parseSearchQuery(value: string | null) {
  const cleaned = cleanSearchQuery(value ?? "");
  const length = Array.from(cleaned).length;
  return length >= COMMUNITY_SEARCH_MIN_LENGTH && length <= COMMUNITY_SEARCH_MAX_LENGTH
    ? cleaned
    : "";
}

/** 신고 사유 분류. 서버에는 "[분류] 상세 내용" 한 줄로 보낸다. "기타"는 상세 내용이 필수다. */
export const COMMUNITY_REPORT_REASONS = [
  "스팸·광고",
  "욕설·비방",
  "음란·불쾌한 내용",
  "개인정보 노출",
  "기타",
] as const;

export const COMMUNITY_REPORT_REASON_MAX = 500;
