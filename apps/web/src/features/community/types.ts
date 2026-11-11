/** 커뮤니티 API 응답 형식 (docs/contracts/api.md 커뮤니티 API) */

export type CommunityPostSort = "POPULAR" | "VIEWS" | "COMMENTS" | "LATEST";

export type CommunityPostType = "NORMAL" | "POLL";

/**
 * 작성자는 회원 ID와 가명(닉네임)만 내려온다.
 * 탈퇴한 회원이면 withdrawn = true이고, memberId 없이 nickname이 "탈퇴한 사용자"로 내려온다.
 */
export type CommunityAuthor =
  | { memberId: number; nickname: string; withdrawn: false }
  | { memberId: null; nickname: string; withdrawn: true };

/** 탈퇴하지 않은 작성자. 차단·신고·사용자별 글 목록에 쓴다. */
export type CommunityActiveAuthor = Extract<CommunityAuthor, { withdrawn: false }>;

/** 글에 붙은 주제. 주제가 없으면 null이다. */
export type CommunityTopicRef = {
  id: number;
  name: string;
};

/** 주제 정보와 보이는 글 수. 자동완성 항목과 주제별 목록 머리에 쓴다. */
export type CommunityTopicSummary = {
  id: number;
  name: string;
  postCount: number;
};

export type CommunityPostSummary = {
  id: number;
  type: CommunityPostType;
  title: string;
  bodyPreview: string;
  author: CommunityAuthor;
  topic: CommunityTopicRef | null;
  likeCount: number;
  commentCount: number;
  viewCount: number;
  createdAt: string;
  likedByMe: boolean;
};

export type CommunityFeedPage = {
  items: CommunityPostSummary[];
  page: number;
  size: number;
  hasNext: boolean;
  /** 비로그인 미리보기. 서버가 상위 4개만 보내며 다음 페이지가 없다. */
  limited: boolean;
};

/** 내 댓글 항목 (S15P31B103-288). 본문은 앞 300자, post는 원글 요약이다. */
export type CommunityMyComment = {
  id: number;
  body: string;
  createdAt: string;
  post: { id: number; type: CommunityPostType; title: string };
};

export type CommunityMyCommentPage = {
  items: CommunityMyComment[];
  page: number;
  size: number;
  hasNext: boolean;
};

/** 글 검색 결과 (S15P31B103-288). 피드 형식에 자판을 바꿔 함께 찾은 검색어와 결과가 없을 때의 주제 제안이 붙는다. */
export type CommunitySearchPage = CommunityFeedPage & {
  /** 예: tkrhk → "사과", ㅓㅁㅍㅁ → "java". 바꾸지 않았으면 null */
  alternateQuery: string | null;
  /** 결과가 없을 때 이름이 비슷한 주제(최대 3개) */
  suggestions: CommunityTopicRef[];
};

export type CommunityPollOption = {
  id: number;
  label: string;
  /** 투표한 뒤에만 채워진다. */
  voteCount: number | null;
};

export type CommunityPoll = {
  options: CommunityPollOption[];
  myOptionId: number | null;
  totalVotes: number | null;
};

/** 사용자별 작성 글. blocked면 내가 차단한 사용자라 items가 비어 있다. */
export type CommunityMemberPosts = {
  member: CommunityActiveAuthor;
  items: CommunityPostSummary[];
  page: number;
  size: number;
  hasNext: boolean;
  blocked: boolean;
};

export type CommunityPostDetail = {
  id: number;
  type: CommunityPostType;
  title: string;
  body: string;
  author: CommunityAuthor;
  topic: CommunityTopicRef | null;
  likeCount: number;
  commentCount: number;
  viewCount: number;
  createdAt: string;
  likedByMe: boolean;
  /** 투표 글만 있다. */
  poll: CommunityPoll | null;
};

export type CommunityComment = {
  id: number;
  body: string;
  author: CommunityAuthor;
  createdAt: string;
};

export type CommunityCommentPage = {
  items: CommunityComment[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type CommunityLikeState = {
  liked: boolean;
  likeCount: number;
};

export type CommunityBlockedMember = {
  memberId: number;
  nickname: string;
  blockedAt: string;
};

export type CommunityReportTargetType = "POST" | "COMMENT" | "MEMBER";

export type CommunityReportPayload = {
  targetType: CommunityReportTargetType;
  targetId: number;
  /** "[사유 분류] 상세 내용" 형식, 1~500자 */
  reason: string;
};

export type CreateCommunityPostPayload = {
  type: CommunityPostType;
  title: string;
  body: string;
  /** 투표 글만 보낸다. */
  options?: string[];
  /** 주제(선택). 같은 주제가 있으면 재사용하고 없으면 서버가 만든다. */
  topicName?: string;
};

export type CommunityPopularPost = {
  id: number;
  type: CommunityPostType;
  title: string;
  author: CommunityAuthor;
  topic: CommunityTopicRef | null;
  likeCount: number;
  commentCount: number;
  viewCount: number;
};
