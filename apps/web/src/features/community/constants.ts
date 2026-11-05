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

/** 신고 사유 분류. 서버에는 "[분류] 상세 내용" 한 줄로 보낸다. "기타"는 상세 내용이 필수다. */
export const COMMUNITY_REPORT_REASONS = [
  "스팸·광고",
  "욕설·비방",
  "음란·불쾌한 내용",
  "개인정보 노출",
  "기타",
] as const;

export const COMMUNITY_REPORT_REASON_MAX = 500;
